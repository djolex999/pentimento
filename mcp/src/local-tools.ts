import { z } from "zod";
import { imageSize } from "../../lib/image-size";
import type { ImageSize } from "../../lib/image-size";
import {
  compositeLayers,
  contactSheet,
  cropImage,
  inspectImage,
  resizeImage,
  splitCheckPixels,
  trimAlpha,
  type CompositeLayer,
} from "./image-ops";
import type { PathGuard } from "./paths";
import { defineTool, stemOf, textResult } from "./tools";
import type { ToolAnnotations, ToolDefinition, ToolResult } from "./tools";

export type LocalToolDeps = {
  guard: PathGuard;
  defaultOutDir: string;
};

const LOCAL_WRITE_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

const LOCAL_READ_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const LOCAL_FREE_NOTE =
  "Free and local (no model call, deterministic). PNG or JPEG inputs only, up to 40 MP.";
const LOCAL_COST_LINE = "cost $0 (local, no model call)";

export const MAX_TOTAL_INPUT_BYTES = 120 * 1024 * 1024;

export function assertTotalInputBytes(running: number, add: number): number {
  const total = running + add;
  if (total > MAX_TOTAL_INPUT_BYTES) {
    throw new Error(
      `Inputs are too large together (${formatMb(total)} MB, maximum ${MAX_TOTAL_INPUT_BYTES / (1024 * 1024)} MB)`,
    );
  }
  return total;
}

const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "background must be #RRGGBB");
const outputDirSchema = z.string().optional();
const pathSchema = z.string().min(1);

type LoadedInput = {
  bytes: Buffer;
  size: ImageSize;
};

async function loadInput(guard: PathGuard, filePath: string): Promise<LoadedInput> {
  const { bytes } = await guard.assertInputFile(filePath);
  // Extension alone is not enough: confirm the real PNG or JPEG magic bytes
  // before handing the buffer to sharp.
  const size = imageSize(bytes);
  return { bytes, size };
}

async function loadInputs(
  guard: PathGuard,
  filePaths: string[],
): Promise<LoadedInput[]> {
  let totalBytes = 0;
  const files: Buffer[] = [];
  for (const filePath of filePaths) {
    const { bytes } = await guard.assertInputFile(filePath);
    totalBytes = assertTotalInputBytes(totalBytes, bytes.length);
    files.push(bytes);
  }
  // Decode/validate headers only after every file passed the byte budget.
  return files.map((bytes) => ({ bytes, size: imageSize(bytes) }));
}

function formatKb(byteLength: number): string {
  return (byteLength / 1024).toFixed(1);
}

function formatMb(byteLength: number): string {
  return (byteLength / (1024 * 1024)).toFixed(1);
}

// KB below 1 MB, so a small file does not read as "0.0 MB".
function formatSize(byteLength: number): string {
  return byteLength < 1024 * 1024
    ? `${formatKb(byteLength)} KB`
    : `${formatMb(byteLength)} MB`;
}

function formatPercent(fraction: number): string {
  return String(Number((fraction * 100).toFixed(1)));
}

function writeReply(options: {
  filePath: string;
  width: number;
  height: number;
  byteLength: number;
  extraLines?: string[];
}): ToolResult {
  const lines = [
    "Wrote 1 file(s):",
    `${options.filePath} (${options.width}x${options.height}, ${formatKb(options.byteLength)} KB)`,
    ...(options.extraLines ?? []),
    LOCAL_COST_LINE,
  ];
  return textResult(lines.join("\n"));
}

export function createLocalTools(deps: LocalToolDeps): ToolDefinition[] {
  async function resolveOutDir(outputDir: string | undefined): Promise<string> {
    // Resolve (and path-guard) the output folder BEFORE any processing: a bad
    // outputDir must fail without reading inputs or doing any work.
    return deps.guard.resolveOutputDir(outputDir ?? deps.defaultOutDir);
  }

  return [
    defineTool({
      name: "pentimento_image_info",
      title: "Inspect local images",
      description:
        "Read the format, pixel dimensions and alpha flag of 1-24 PNG or JPEG files without writing anything. " +
        LOCAL_FREE_NOTE,
      inputSchema: z.object({
        paths: z.array(pathSchema).min(1).max(24),
      }),
      annotations: LOCAL_READ_ANNOTATIONS,
      handler: async (args) => {
        const lines: string[] = [];
        const inputs = await loadInputs(deps.guard, args.paths);
        for (let index = 0; index < args.paths.length; index += 1) {
          const filePath = args.paths[index];
          const { bytes, size } = inputs[index];
          const info = await inspectImage(bytes);
          lines.push(
            `${filePath}: ${size.type} ${info.width}x${info.height}, alpha ${info.hasAlpha ? "yes" : "no"}, ${formatSize(bytes.length)}`,
          );
        }
        lines.push(LOCAL_COST_LINE);
        return textResult(lines.join("\n"));
      },
    }),

    defineTool({
      name: "pentimento_resize",
      title: "Resize an image locally",
      description:
        "Resize a PNG or JPEG to the requested width and/or height with sharp and write a new file to the output folder (never overwrites). " +
        LOCAL_FREE_NOTE,
      inputSchema: z
        .object({
          path: pathSchema,
          width: z.number().int().min(1).max(12000).optional(),
          height: z.number().int().min(1).max(12000).optional(),
          fit: z.enum(["inside", "fill", "cover", "contain"]).default("inside"),
          format: z.enum(["png", "jpeg"]).optional(),
          quality: z.number().int().min(1).max(100).default(90),
          background: hexColorSchema.default("#ffffff"),
          outputDir: outputDirSchema,
        })
        .refine(
          (value) => value.width !== undefined || value.height !== undefined,
          { message: "At least one of width or height is required" },
        ),
      annotations: LOCAL_WRITE_ANNOTATIONS,
      handler: async (args) => {
        const outDir = await resolveOutDir(args.outputDir);
        const { bytes, size } = await loadInput(deps.guard, args.path);
        const result = await resizeImage(bytes, {
          width: args.width,
          height: args.height,
          fit: args.fit,
          format: args.format,
          quality: args.quality,
          background: args.background,
        });
        const filePath = await deps.guard.writeOutputFile(
          outDir,
          stemOf(args.path),
          "resize",
          result.bytes,
          result.ext,
        );
        return writeReply({
          filePath,
          width: result.width,
          height: result.height,
          byteLength: result.bytes.length,
          extraLines: [
            `From ${size.width}x${size.height} ${size.type}, fit ${args.fit}.`,
          ],
        });
      },
    }),

    defineTool({
      name: "pentimento_crop",
      title: "Crop an image locally",
      description:
        "Crop a PNG or JPEG to a rectangle (left, top, width, height) and write a new file in the same format to the output folder (never overwrites). " +
        LOCAL_FREE_NOTE,
      inputSchema: z.object({
        path: pathSchema,
        left: z.number().int().min(0),
        top: z.number().int().min(0),
        width: z.number().int().min(1).max(12000),
        height: z.number().int().min(1).max(12000),
        outputDir: outputDirSchema,
      }),
      annotations: LOCAL_WRITE_ANNOTATIONS,
      handler: async (args) => {
        const outDir = await resolveOutDir(args.outputDir);
        const { bytes } = await loadInput(deps.guard, args.path);
        const result = await cropImage(bytes, {
          left: args.left,
          top: args.top,
          width: args.width,
          height: args.height,
        });
        const filePath = await deps.guard.writeOutputFile(
          outDir,
          stemOf(args.path),
          "crop",
          result.bytes,
          result.ext,
        );
        return writeReply({
          filePath,
          width: result.width,
          height: result.height,
          byteLength: result.bytes.length,
        });
      },
    }),

    defineTool({
      name: "pentimento_trim",
      title: "Trim transparent edges locally",
      description:
        "Trim the fully transparent border of a PNG by scanning its alpha channel, with an optional alpha threshold and padding, and write a PNG to the output folder (never overwrites). " +
        LOCAL_FREE_NOTE,
      inputSchema: z.object({
        path: pathSchema,
        alphaThreshold: z.number().int().min(0).max(254).default(0),
        padding: z.number().int().min(0).max(512).default(0),
        outputDir: outputDirSchema,
      }),
      annotations: LOCAL_WRITE_ANNOTATIONS,
      handler: async (args) => {
        const outDir = await resolveOutDir(args.outputDir);
        const { bytes } = await loadInput(deps.guard, args.path);
        const result = await trimAlpha(bytes, {
          alphaThreshold: args.alphaThreshold,
          padding: args.padding,
        });
        const filePath = await deps.guard.writeOutputFile(
          outDir,
          stemOf(args.path),
          "trim",
          result.bytes,
          "png",
        );
        return writeReply({
          filePath,
          width: result.width,
          height: result.height,
          byteLength: result.bytes.length,
          extraLines: [
            `Trimmed ${result.originalWidth}x${result.originalHeight} -> ${result.width}x${result.height}, offset left ${result.left} top ${result.top}`,
          ],
        });
      },
    }),

    defineTool({
      name: "pentimento_composite",
      title: "Composite layers locally",
      description:
        "Stack 1-16 PNG or JPEG layers (bottom layer first) onto one canvas, with optional offsets, opacity and visibility, and write a PNG to the output folder (never overwrites). " +
        LOCAL_FREE_NOTE,
      inputSchema: z.object({
        layers: z
          .array(
            z.object({
              path: pathSchema,
              left: z.number().int().default(0),
              top: z.number().int().default(0),
              opacity: z.number().min(0).max(1).default(1),
              visible: z.boolean().default(true),
            }),
          )
          .min(1)
          .max(16),
        width: z.number().int().min(1).max(12000).optional(),
        height: z.number().int().min(1).max(12000).optional(),
        fit: z.enum(["stretch", "none"]).default("stretch"),
        outputDir: outputDirSchema,
      }),
      annotations: LOCAL_WRITE_ANNOTATIONS,
      handler: async (args) => {
        const outDir = await resolveOutDir(args.outputDir);
        const loaded = await loadInputs(
          deps.guard,
          args.layers.map((layer) => layer.path),
        );
        const layers: CompositeLayer[] = args.layers.map((layer, index) => ({
          bytes: loaded[index].bytes,
          left: layer.left,
          top: layer.top,
          opacity: layer.opacity,
          visible: layer.visible,
        }));
        const result = await compositeLayers(layers, {
          width: args.width,
          height: args.height,
          fit: args.fit,
        });
        const firstPath = args.layers[0].path;
        const filePath = await deps.guard.writeOutputFile(
          outDir,
          stemOf(firstPath),
          "composite",
          result.bytes,
          result.ext,
        );

        const hiddenNumbers = args.layers
          .map((layer, index) => (layer.visible ? null : index + 1))
          .filter((value): value is number => value !== null);
        const notes: string[] = [];
        if (hiddenNumbers.length > 0) {
          notes.push(
            `${hiddenNumbers.length === 1 ? "layer" : "layers"} ${hiddenNumbers.join(", ")} hidden`,
          );
        }
        if (result.outside > 0) {
          notes.push(`${result.outside} outside the canvas`);
        }
        const summary =
          `${result.composited} of ${args.layers.length} layers composited` +
          (notes.length > 0 ? ` (${notes.join(", ")})` : "") +
          ".";
        return writeReply({
          filePath,
          width: result.width,
          height: result.height,
          byteLength: result.bytes.length,
          extraLines: [summary],
        });
      },
    }),

    defineTool({
      name: "pentimento_contact_sheet",
      title: "Build a contact sheet locally",
      description:
        "Fit 1-24 PNG or JPEG images into a grid of square cells and write one PNG contact sheet to the output folder (never overwrites, no text labels). " +
        LOCAL_FREE_NOTE,
      inputSchema: z.object({
        paths: z.array(pathSchema).min(1).max(24),
        columns: z.number().int().min(1).max(8).optional(),
        cell: z.number().int().min(64).max(1024).default(256),
        gap: z.number().int().min(0).max(64).default(8),
        background: z.enum(["white", "black", "transparent"]).default("white"),
        outputDir: outputDirSchema,
      }),
      annotations: LOCAL_WRITE_ANNOTATIONS,
      handler: async (args) => {
        const outDir = await resolveOutDir(args.outputDir);
        const images = (await loadInputs(deps.guard, args.paths)).map(
          (input) => input.bytes,
        );
        const result = await contactSheet(images, {
          columns: args.columns,
          cell: args.cell,
          gap: args.gap,
          background: args.background,
        });
        const firstPath = args.paths[0];
        const filePath = await deps.guard.writeOutputFile(
          outDir,
          stemOf(firstPath),
          "sheet",
          result.bytes,
          result.ext,
        );
        const cellLines = args.paths.map(
          (inputPath, index) => `cell ${index + 1}: ${inputPath}`,
        );
        return writeReply({
          filePath,
          width: result.width,
          height: result.height,
          byteLength: result.bytes.length,
          extraLines: [...cellLines, `${result.columns} x ${result.rows}`],
        });
      },
    }),

    defineTool({
      name: "pentimento_split_check",
      title: "Check split layers locally",
      description:
        "Compare a source PNG or JPEG with 1-16 split layers on a 256 px canvas over an 8x8 grid and report the difference; writes nothing. " +
        LOCAL_FREE_NOTE,
      inputSchema: z.object({
        sourcePath: pathSchema,
        layerPaths: z.array(pathSchema).min(1).max(16),
      }),
      annotations: LOCAL_READ_ANNOTATIONS,
      handler: async (args) => {
        const loaded = await loadInputs(deps.guard, [
          args.sourcePath,
          ...args.layerPaths,
        ]);
        const source = loaded[0];
        const layers = loaded.slice(1).map((input) => input.bytes);
        const result = await splitCheckPixels(source.bytes, layers);
        const lines = [
          `Split check: ${result.level} (mean difference ${result.overall.toFixed(1)} of 255).`,
        ];
        for (const region of result.regions.slice(0, 6)) {
          lines.push(
            `Differs most at x ${formatPercent(region.x)}% y ${formatPercent(region.y)}% ` +
              `(${formatPercent(region.width)}% x ${formatPercent(region.height)}%), diff ${region.diff.toFixed(1)}`,
          );
        }
        if (result.shapeMismatch !== null) {
          lines.push(
            `Shape mismatch: source ${result.shapeMismatch.sourceWidth}x${result.shapeMismatch.sourceHeight}, ` +
              `layers ${result.shapeMismatch.layerWidth}x${result.shapeMismatch.layerHeight}.`,
          );
        }
        lines.push(LOCAL_COST_LINE);
        return textResult(lines.join("\n"));
      },
    }),
  ];
}
