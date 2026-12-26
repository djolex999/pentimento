import path from "node:path";
import { z } from "zod";
import type { ServerNotification } from "@modelcontextprotocol/sdk/types.js";
import {
  SUPPORTED_ASPECT_RATIOS,
  nearestAspectRatio,
} from "../../lib/aspect";
import { estimateCostUsd, formatUsd } from "../../lib/cost";
import { imageSize as readImageSize } from "../../lib/image-size";
import {
  Nb3Error,
  type Nb3Image,
  type Nb3Request,
  type Nb3Result,
} from "../../lib/nb3";
import { parseNb3Request } from "../../lib/nb3-validate";
import { estimateOpCostUsd, formatBudget, type Budget } from "./budget";
import { IMAGE_LIMITS, resizeImage } from "./image-ops";
import type { PathGuard } from "./paths";

export type Runner = (req: Nb3Request) => Promise<Nb3Result>;

export type ToolDeps = {
  runner: Runner;
  budget: Budget;
  guard: PathGuard;
  defaultOutDir: string;
  progressIntervalMs?: number;
};

export type ToolAnnotations = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

export type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

export type ToolExtra = {
  signal: AbortSignal;
  _meta?: { progressToken?: string | number };
  sendNotification: (notification: ServerNotification) => Promise<void>;
};

export type ToolDefinition = {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodType<unknown>;
  annotations: ToolAnnotations;
  handler: (args: unknown, extra: ToolExtra) => Promise<ToolResult>;
};

type CostOp =
  | "layers"
  | "transparent"
  | "edit"
  | "mask"
  | "cutout"
  | "depth"
  | "normals"
  | "upscale"
  | "svg";

type CostSize = "1K" | "2K" | "4K";

const TOOL_NAMES = [
  "pentimento_split",
  "pentimento_transparent",
  "pentimento_edit",
  "pentimento_mask_edit",
  "pentimento_cutout",
  "pentimento_map",
  "pentimento_upscale",
  "pentimento_svg",
] as const;

type CostSpec = {
  op: CostOp;
  size: CostSize;
  inputImages: number;
  outputImages: number;
};

type CostToolInput =
  | { tool: "pentimento_split"; size: CostSize; parts: number }
  | { tool: "pentimento_transparent"; size: CostSize }
  | { tool: "pentimento_edit"; size: CostSize; references: number }
  | { tool: "pentimento_mask_edit"; size: CostSize }
  | { tool: "pentimento_cutout"; size: CostSize; objects: number }
  | { tool: "pentimento_map"; size: CostSize; kind: "depth" | "normals" }
  | { tool: "pentimento_upscale"; size: CostSize; images: number }
  | { tool: "pentimento_svg"; size: CostSize };

// The single source of per-tool op and image counts, shared by the handlers
// and pentimento_estimate so the two cannot drift.
export function costForTool(input: CostToolInput): CostSpec {
  switch (input.tool) {
    case "pentimento_split":
      return {
        op: "layers",
        size: input.size,
        inputImages: 1,
        outputImages: input.parts,
      };
    case "pentimento_transparent":
      return {
        op: "transparent",
        size: input.size,
        inputImages: 0,
        outputImages: 1,
      };
    case "pentimento_edit":
      return {
        op: "edit",
        size: input.size,
        inputImages: 1 + input.references,
        outputImages: 1,
      };
    case "pentimento_mask_edit":
      return {
        op: "mask",
        size: input.size,
        inputImages: 2,
        outputImages: 1,
      };
    case "pentimento_cutout":
      return {
        op: "cutout",
        size: input.size,
        inputImages: 1,
        outputImages: input.objects,
      };
    case "pentimento_map":
      return {
        op: input.kind,
        size: input.size,
        inputImages: 1,
        outputImages: 1,
      };
    case "pentimento_upscale":
      return {
        op: "upscale",
        size: input.size,
        inputImages: input.images,
        outputImages: input.images,
      };
    case "pentimento_svg":
      return {
        op: "svg",
        size: input.size,
        inputImages: 0,
        // shortcut: svg returns an SVG plus a raster preview; cost not measured live, upper bound
        outputImages: 2,
      };
  }
}

type LoadedImage = {
  image: Nb3Image;
  width: number;
  height: number;
  type: "png" | "jpeg";
};

const CANCELLED_MESSAGE =
  "Cancelled. The provider call may still be billed; the estimate was counted.";

// Both providers need some text; the layer count is added by the request itself.
const DEFAULT_SPLIT_PROMPT = "Separate the main elements of the picture.";

const PROVIDER_COST_NOTE =
  "Spends money on the image provider; the estimate is checked against the session cap first.";

// New files only: no tool overwrites or deletes anything, but each call costs
// money and reaches an external service, so none of them are read-only or
// idempotent.
const TOOL_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};

const ESTIMATE_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const sizeSchema = z.enum(["1K", "2K", "4K"]).default("2K");
const upscaleSizeSchema = z.enum(["2K", "4K"]).default("2K");
const aspectRatioSchema = z.string().refine(
  (value) => SUPPORTED_ASPECT_RATIOS.includes(value),
  { message: `aspectRatio must be one of: ${SUPPORTED_ASPECT_RATIOS.join(", ")}` },
);

const estimateInputSchema = z.object({
  tool: z.enum(TOOL_NAMES),
  size: sizeSchema,
  parts: z.number().int().min(3).max(6).default(4),
  references: z.number().int().min(0).max(6).default(0),
  objects: z.number().int().min(1).max(6).default(2),
  images: z.number().int().min(1).max(14).default(1),
  kind: z.enum(["depth", "normals"]).default("depth"),
});

export function errorResult(text: string): ToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}

export function textResult(text: string): ToolResult {
  return { content: [{ type: "text", text }] };
}

export function stemOf(filePath: string): string {
  return path.basename(filePath, path.extname(filePath));
}

function outputExtension(mime: string): "png" | "jpg" {
  const base = mime.split(";")[0].trim().toLowerCase();
  if (base === "image/png") return "png";
  if (base === "image/jpeg" || base === "image/jpg") return "jpg";
  throw new Error(`The model returned an unsupported image type: ${mime}`);
}

type PreparedImage =
  | {
      kind: "raster";
      index: number; // position in the provider's answer
      bytes: Buffer;
      width: number;
      height: number;
      ext: "png" | "jpg";
    }
  | { kind: "svg"; index: number; bytes: Buffer };

function prepareImage(image: Nb3Image, index: number): PreparedImage {
  const bytes = Buffer.from(image.data, "base64");
  if (image.mime.toLowerCase().includes("svg")) {
    const text = bytes.toString("utf8");
    if (!text.includes("<svg")) {
      throw new Error("The model returned an SVG file that is not valid SVG");
    }
    // Active content: a script element, an event-handler attribute
    // (onload=, onclick=...) or a javascript: link.
    if (/<script|\son[a-z]+\s*=|javascript:/i.test(text)) {
      throw new Error(
        "The SVG contained active content (a script, an event handler or a javascript: link) and was not written",
      );
    }
    return { kind: "svg", index, bytes };
  }
  const size = readImageSize(bytes);
  return {
    kind: "raster",
    index,
    bytes,
    width: size.width,
    height: size.height,
    ext: outputExtension(image.mime),
  };
}

async function loadImage(guard: PathGuard, filePath: string): Promise<LoadedImage> {
  const { bytes } = await guard.assertInputFile(filePath);
  const size = readImageSize(bytes);
  return {
    image: {
      mime: size.type === "png" ? "image/png" : "image/jpeg",
      data: bytes.toString("base64"),
    },
    width: size.width,
    height: size.height,
    type: size.type,
  };
}

export function defineTool<TArgs>(definition: {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodType<TArgs>;
  annotations?: ToolAnnotations;
  handler: (args: TArgs, extra: ToolExtra) => Promise<ToolResult>;
}): ToolDefinition {
  return {
    name: definition.name,
    title: definition.title,
    description: definition.description,
    inputSchema: definition.inputSchema,
    annotations: definition.annotations ?? TOOL_ANNOTATIONS,
    handler: async (rawArgs, extra) => {
      try {
        // The SDK validates first; parsing again only gives the handler a typed
        // value and keeps direct calls (the checks) subject to the same schema.
        const args = definition.inputSchema.parse(rawArgs);
        return await definition.handler(args, extra);
      } catch (error) {
        return errorResult(
          error instanceof Error ? error.message : "Unexpected error",
        );
      }
    },
  };
}

type RunOutcome<T> =
  | { status: "done"; value: T }
  | { status: "cancelled" };

async function runWithProgress<T>(
  run: () => Promise<T>,
  extra: ToolExtra,
  intervalMs: number,
): Promise<RunOutcome<T>> {
  const token = extra._meta?.progressToken;
  let timer: ReturnType<typeof setInterval> | undefined;
  let lastProgress = 0;

  if (token !== undefined) {
    const startedAt = Date.now();
    timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      // Elapsed whole seconds, forced to increase so clients never see a
      // repeated progress value on a fast timer.
      const progress = Math.max(elapsed, lastProgress + 1);
      lastProgress = progress;
      const notification = {
        method: "notifications/progress" as const,
        params: {
          progressToken: token,
          progress,
          message: `Waiting for the model… ${progress}s`,
        },
      };
      void extra.sendNotification(notification).catch(() => {
        // A dropped progress notification must never fail the paid call.
      });
    }, intervalMs);
  }

  let abortListener: (() => void) | undefined;
  const cancelled = new Promise<{ status: "cancelled" }>((resolve) => {
    if (extra.signal.aborted) {
      resolve({ status: "cancelled" });
      return;
    }
    abortListener = () => resolve({ status: "cancelled" });
    extra.signal.addEventListener("abort", abortListener, { once: true });
  });

  const running = run();
  // If the call is cancelled first, a later rejection must not crash the server.
  running.catch(() => undefined);
  try {
    return await Promise.race([
      running.then((value) => ({ status: "done" as const, value })),
      cancelled,
    ]);
  } finally {
    if (timer !== undefined) clearInterval(timer);
    if (abortListener !== undefined) {
      extra.signal.removeEventListener("abort", abortListener);
    }
  }
}

export function createTools(deps: ToolDeps): ToolDefinition[] {
  const intervalMs = deps.progressIntervalMs ?? 5000;

  async function execute(options: {
    request: Nb3Request;
    extra: ToolExtra;
    outputDir?: string;
    stems: string[];
    expectedCount?: number;
    cost: CostSpec;
    editNote?: { ratio: string; stretch: number };
    resizeTo?: { width: number; height: number };
  }): Promise<ToolResult> {
    // Resolve (and path-guard) the output folder BEFORE spending anything:
    // a bad outputDir must fail without a paid provider call.
    const outDir = await deps.guard.resolveOutputDir(
      options.outputDir ?? deps.defaultOutDir,
    );
    const estimate = estimateOpCostUsd(options.cost);
    // Reserve (not just check) so parallel calls cannot all pass the cap
    // against the same headroom; the reservation is settled on every path.
    const reservation = deps.budget.reserve(estimate);
    if (!reservation.ok) {
      return errorResult(reservation.message);
    }

    let outcome: Awaited<ReturnType<typeof runWithProgress<Nb3Result>>>;
    try {
      outcome = await runWithProgress(
        () => deps.runner(options.request),
        options.extra,
        intervalMs,
      );
    } catch (error) {
      // Only a call known to be refused before any generation is free. Anything
      // else (timeout, no images, unknown) may be billed, so it counts.
      if (error instanceof Nb3Error && !error.maybeBilled) {
        reservation.settle(0);
        throw error;
      }
      reservation.settle(estimate);
      const message = error instanceof Error ? error.message : "Unexpected error";
      return errorResult(
        `${message}\nThe provider may have billed this call, so its estimate was counted: ≈ ${formatUsd(estimate)} (${formatBudget(deps.budget)}).`,
      );
    }

    if (outcome.status === "cancelled") {
      // The provider call cannot be cancelled, so it may still be billed.
      reservation.settle(estimate);
      return errorResult(CANCELLED_MESSAGE);
    }

    const result = outcome.value;
    const reported =
      result.costUsd ??
      (result.usage
        ? estimateCostUsd({
            input: result.usage.input,
            output: result.usage.output,
            thoughts: result.usage.thoughts,
          })
        : estimate);
    const actualCost =
      Number.isFinite(reported) && reported >= 0 ? reported : estimate;
    reservation.settle(actualCost);

    const costLine = `cost ≈ ${formatUsd(actualCost)} (${formatBudget(deps.budget)})`;

    // The images are paid for: one that cannot be used is skipped and named in
    // the reply, and the others are still written.
    const prepared: PreparedImage[] = [];
    const skipped: string[] = [];
    result.images.forEach((image, index) => {
      try {
        prepared.push(prepareImage(image, index));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unexpected error";
        skipped.push(`Skipped image ${index + 1} of ${result.images.length}: ${message}`);
      }
    });
    if (prepared.length === 0) {
      return errorResult([...skipped, costLine].join("\n"));
    }

    const firstRaster = prepared[0];
    const returnedSize =
      firstRaster !== undefined && firstRaster.kind === "raster"
        ? { width: firstRaster.width, height: firstRaster.height }
        : undefined;

    type ResizeOutcome =
      | { kind: "resized"; width: number; height: number; stretch: number }
      | { kind: "failed"; message: string };

    let resizeOutcome: ResizeOutcome | undefined;
    if (options.resizeTo !== undefined) {
      const target = prepared.find(
        (item): item is Extract<PreparedImage, { kind: "raster" }> =>
          item.kind === "raster",
      );
      if (target !== undefined) {
        const inputRatio = options.resizeTo.width / options.resizeTo.height;
        const returnedRatio = target.width / target.height;
        const stretch =
          Math.max(inputRatio, returnedRatio) /
            Math.min(inputRatio, returnedRatio) -
          1;
        try {
          const resized = await resizeImage(target.bytes, {
            width: options.resizeTo.width,
            height: options.resizeTo.height,
            fit: "fill",
            format: "png",
          });
          target.bytes = resized.bytes;
          target.width = resized.width;
          target.height = resized.height;
          target.ext = resized.ext;
          resizeOutcome = {
            kind: "resized",
            width: resized.width,
            height: resized.height,
            stretch,
          };
        } catch (error) {
          resizeOutcome = {
            kind: "failed",
            message: error instanceof Error ? error.message : String(error),
          };
        }
      }
    }

    type WrittenFile =
      | { kind: "raster"; filePath: string; width: number; height: number; byteLength: number }
      | { kind: "svg"; filePath: string; byteLength: number };

    const written: WrittenFile[] = [];
    for (const item of prepared) {
      const stem =
        options.stems[item.index] ??
        options.stems[options.stems.length - 1] ??
        "image";
      let filePath: string;
      try {
        filePath = await deps.guard.writeOutputFile(
          outDir,
          stem,
          options.request.op,
          item.bytes,
          item.kind === "svg" ? "svg" : item.ext,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unexpected error";
        return errorResult(
          [
            `Could not write image ${item.index + 1} of ${result.images.length}: ${message}`,
            ...written.map((file) => `Already written: ${file.filePath}`),
            costLine,
          ].join("\n"),
        );
      }
      written.push(
        item.kind === "svg"
          ? { kind: "svg", filePath, byteLength: item.bytes.length }
          : {
              kind: "raster",
              filePath,
              width: item.width,
              height: item.height,
              byteLength: item.bytes.length,
            },
      );
    }

    const lines = [`Wrote ${written.length} file(s):`];
    for (const file of written) {
      const kb = (file.byteLength / 1024).toFixed(1);
      lines.push(
        file.kind === "svg"
          ? `${file.filePath} (${kb} KB)`
          : `${file.filePath} (${file.width}x${file.height}, ${kb} KB)`,
      );
    }

    if (
      options.request.op === "svg" &&
      !prepared.some((item) => item.kind === "svg")
    ) {
      lines.push(
        "Warning: no SVG file was returned, only a raster preview.",
      );
    }

    if (options.editNote !== undefined) {
      if (returnedSize !== undefined) {
        lines.push(
          `Returned size: ${returnedSize.width}x${returnedSize.height}.`,
        );
      }
      if (resizeOutcome?.kind === "resized") {
        const pct = (resizeOutcome.stretch * 100).toFixed(1);
        lines.push(
          resizeOutcome.stretch > 0.02
            ? `Resized to ${resizeOutcome.width}x${resizeOutcome.height} (stretched by ${pct}%).`
            : `Resized to ${resizeOutcome.width}x${resizeOutcome.height}.`,
        );
      } else if (resizeOutcome?.kind === "failed") {
        lines.push(
          `Note: the result could not be resized (${resizeOutcome.message}); written at the returned size.`,
        );
        lines.push(
          `Note: the input's aspect ratio was snapped to ${options.editNote.ratio}; the result is not resized.`,
        );
      } else if (options.editNote.stretch > 0.02) {
        lines.push(
          `Note: the input's aspect ratio was snapped to ${options.editNote.ratio}; the result is not resized.`,
        );
      }
    }

    if (
      options.expectedCount !== undefined &&
      result.images.length !== options.expectedCount
    ) {
      lines.push(
        `Warning: asked for ${options.expectedCount} image(s), got ${result.images.length}.`,
      );
    }

    lines.push(...skipped);
    if (result.warning) lines.push(`Warning: ${result.warning}`);
    lines.push(costLine);
    return textResult(lines.join("\n"));
  }

  return [
    defineTool({
      name: "pentimento_split",
      title: "Split into layers",
      description:
        "Split one PNG or JPEG into 3-6 registered full-canvas layers with Nano Banana 3. " +
        "Writes one PNG per layer to the output folder (a clean background plus isolated elements). " +
        PROVIDER_COST_NOTE,
      inputSchema: z.object({
        path: z.string().min(1),
        parts: z.number().int().min(3).max(6).default(4),
        prompt: z.string().optional(),
        size: sizeSchema,
        outputDir: z.string().optional(),
      }),
      handler: async (args, extra) => {
        const input = await loadImage(deps.guard, args.path);
        const body: Nb3Request = {
          op: "layers",
          prompt: args.prompt?.trim() || DEFAULT_SPLIT_PROMPT,
          image: input.image,
          layerCount: args.parts,
          imageSize: args.size,
          thinking: "medium",
        };
        const request = parseNb3Request(body);
        return execute({
          request,
          extra,
          outputDir: args.outputDir,
          stems: [stemOf(args.path)],
          expectedCount: args.parts,
          cost: costForTool({
            tool: "pentimento_split",
            size: args.size,
            parts: args.parts,
          }),
        });
      },
    }),

    defineTool({
      name: "pentimento_transparent",
      title: "Make a transparent PNG",
      description:
        "Generate a transparent-background PNG from a text prompt with Nano Banana 3. " +
        "Writes one PNG to the output folder; optional aspectRatio must be one of the supported ratios. " +
        PROVIDER_COST_NOTE,
      inputSchema: z.object({
        prompt: z.string(),
        size: sizeSchema,
        aspectRatio: aspectRatioSchema.optional(),
        outputDir: z.string().optional(),
      }),
      handler: async (args, extra) => {
        const body: Nb3Request = {
          op: "transparent",
          prompt: args.prompt.trim(),
          imageSize: args.size,
          thinking: "medium",
          ...(args.aspectRatio === undefined
            ? {}
            : { aspectRatio: args.aspectRatio }),
        };
        const request = parseNb3Request(body);
        return execute({
          request,
          extra,
          outputDir: args.outputDir,
          stems: ["image"],
          cost: costForTool({
            tool: "pentimento_transparent",
            size: args.size,
          }),
        });
      },
    }),

    defineTool({
      name: "pentimento_edit",
      title: "Edit an image",
      description:
        "Edit a PNG or JPEG with a prompt and up to 6 reference images using Nano Banana 3. " +
        "The aspect ratio is chosen from the input's real dimensions; the result is written at the model's returned size (not resized) unless resizeToInput is true. " +
        PROVIDER_COST_NOTE,
      inputSchema: z.object({
        path: z.string().min(1),
        prompt: z.string(),
        references: z.array(z.string().min(1)).max(6).optional(),
        size: sizeSchema,
        outputDir: z.string().optional(),
        resizeToInput: z
          .boolean()
          .default(false)
          .describe(
            "resize the result to the input image's pixel size, stretching it if the aspect ratio differs; local and free",
          ),
      }),
      handler: async (args, extra) => {
        const input = await loadImage(deps.guard, args.path);
        if (
          args.resizeToInput &&
          (input.width > IMAGE_LIMITS.maxSide ||
            input.height > IMAGE_LIMITS.maxSide ||
            input.width * input.height > IMAGE_LIMITS.maxPixels)
        ) {
          throw new Error(
            `resizeToInput needs an input up to ${IMAGE_LIMITS.maxSide} px per side and ${IMAGE_LIMITS.maxPixels / 1_000_000} MP; this one is ${input.width}x${input.height}. Turn resizeToInput off or shrink the input first.`,
          );
        }
        const references: Nb3Image[] = [];
        for (const referencePath of args.references ?? []) {
          references.push((await loadImage(deps.guard, referencePath)).image);
        }
        const ratio = nearestAspectRatio(input.width, input.height);
        const body: Nb3Request = {
          op: "edit",
          prompt: args.prompt.trim(),
          image: input.image,
          references,
          aspectRatio: ratio.ratio,
          imageSize: args.size,
          thinking: "medium",
        };
        const request = parseNb3Request(body);
        return execute({
          request,
          extra,
          outputDir: args.outputDir,
          stems: [stemOf(args.path)],
          editNote: { ratio: ratio.ratio, stretch: ratio.stretch },
          resizeTo: args.resizeToInput
            ? { width: input.width, height: input.height }
            : undefined,
          cost: costForTool({
            tool: "pentimento_edit",
            size: args.size,
            references: references.length,
          }),
        });
      },
    }),

    defineTool({
      name: "pentimento_mask_edit",
      title: "Mask edit",
      description:
        "Edit the white area of a PNG mask using Nano Banana 3 (Google only). " +
        "The base image may be PNG or JPEG and the mask must be PNG; writes one PNG to the output folder. " +
        PROVIDER_COST_NOTE,
      inputSchema: z.object({
        path: z.string().min(1),
        maskPath: z.string().min(1),
        prompt: z.string(),
        size: sizeSchema,
        outputDir: z.string().optional(),
      }),
      handler: async (args, extra) => {
        const input = await loadImage(deps.guard, args.path);
        const mask = await loadImage(deps.guard, args.maskPath);
        if (mask.type !== "png") {
          throw new Error(`The mask must be a PNG file: ${args.maskPath}`);
        }
        const body: Nb3Request = {
          op: "mask",
          prompt: args.prompt.trim(),
          image: input.image,
          mask: mask.image,
          imageSize: args.size,
          thinking: "medium",
        };
        const request = parseNb3Request(body);
        return execute({
          request,
          extra,
          outputDir: args.outputDir,
          stems: [stemOf(args.path)],
          cost: costForTool({
            tool: "pentimento_mask_edit",
            size: args.size,
          }),
        });
      },
    }),

    defineTool({
      name: "pentimento_cutout",
      title: "Cut out objects",
      description:
        "Cut 1-6 named objects out of a PNG or JPEG using Nano Banana 3 (Google only). " +
        "Writes one transparent PNG per object, in the order asked. " +
        PROVIDER_COST_NOTE,
      inputSchema: z.object({
        path: z.string().min(1),
        objects: z.array(z.string().trim().min(1)).min(1).max(6),
        size: sizeSchema,
        outputDir: z.string().optional(),
      }),
      handler: async (args, extra) => {
        const input = await loadImage(deps.guard, args.path);
        const ratio = nearestAspectRatio(input.width, input.height);
        const body: Nb3Request = {
          op: "cutout",
          prompt: "",
          objects: args.objects,
          image: input.image,
          aspectRatio: ratio.ratio,
          imageSize: args.size,
          thinking: "medium",
        };
        const request = parseNb3Request(body);
        return execute({
          request,
          extra,
          outputDir: args.outputDir,
          stems: [stemOf(args.path)],
          expectedCount: args.objects.length,
          cost: costForTool({
            tool: "pentimento_cutout",
            size: args.size,
            objects: args.objects.length,
          }),
        });
      },
    }),

    defineTool({
      name: "pentimento_map",
      title: "Depth or normals map",
      description:
        "Build a depth map or a camera-space normals map from a PNG or JPEG using Nano Banana 3 (Google only). " +
        "Writes one PNG to the output folder. " +
        PROVIDER_COST_NOTE,
      inputSchema: z.object({
        path: z.string().min(1),
        kind: z.enum(["depth", "normals"]),
        size: sizeSchema,
        outputDir: z.string().optional(),
      }),
      handler: async (args, extra) => {
        const input = await loadImage(deps.guard, args.path);
        const ratio = nearestAspectRatio(input.width, input.height);
        const body: Nb3Request = {
          op: args.kind,
          prompt: "",
          image: input.image,
          aspectRatio: ratio.ratio,
          imageSize: args.size,
          thinking: "high",
        };
        const request = parseNb3Request(body);
        return execute({
          request,
          extra,
          outputDir: args.outputDir,
          stems: [stemOf(args.path)],
          cost: costForTool({
            tool: "pentimento_map",
            size: args.size,
            kind: args.kind,
          }),
        });
      },
    }),

    defineTool({
      name: "pentimento_upscale",
      title: "Upscale images",
      description:
        "Upscale 1-14 PNG or JPEG images to 2K or 4K with Nano Banana 3 (Google only). " +
        "Writes one PNG per input, in the same order. " +
        PROVIDER_COST_NOTE,
      inputSchema: z.object({
        paths: z.array(z.string().min(1)).min(1).max(14),
        size: upscaleSizeSchema,
        outputDir: z.string().optional(),
      }),
      handler: async (args, extra) => {
        const images: Nb3Image[] = [];
        const stems: string[] = [];
        for (const inputPath of args.paths) {
          images.push((await loadImage(deps.guard, inputPath)).image);
          stems.push(stemOf(inputPath));
        }
        const body: Nb3Request = {
          op: "upscale",
          prompt: "",
          images,
          imageSize: args.size,
        };
        const request = parseNb3Request(body);
        return execute({
          request,
          extra,
          outputDir: args.outputDir,
          stems,
          expectedCount: args.paths.length,
          cost: costForTool({
            tool: "pentimento_upscale",
            size: args.size,
            images: args.paths.length,
          }),
        });
      },
    }),

    defineTool({
      name: "pentimento_svg",
      title: "Create SVG",
      description:
        "Create an SVG from a text prompt with Nano Banana 3 (Google only; experimental: this op has never been run live). " +
        "Writes the SVG to the output folder and, when returned, a raster preview; optional aspectRatio must be one of the supported ratios. " +
        "An SVG that is not valid or contains active content (script, event handler, javascript: link) is refused. " +
        PROVIDER_COST_NOTE,
      inputSchema: z.object({
        prompt: z.string().min(1),
        size: sizeSchema,
        aspectRatio: aspectRatioSchema.optional(),
        outputDir: z.string().optional(),
      }),
      handler: async (args, extra) => {
        const body: Nb3Request = {
          op: "svg",
          prompt: args.prompt.trim(),
          imageSize: args.size,
          thinking: "medium",
          ...(args.aspectRatio === undefined
            ? {}
            : { aspectRatio: args.aspectRatio }),
        };
        const request = parseNb3Request(body);
        return execute({
          request,
          extra,
          outputDir: args.outputDir,
          stems: ["image"],
          cost: costForTool({
            tool: "pentimento_svg",
            size: args.size,
          }),
        });
      },
    }),

    defineTool({
      name: "pentimento_estimate",
      title: "Estimate a call's cost",
      description:
        "Estimate what a call to one of the Pentimento tools would cost, without reading or writing files, " +
        "calling the image provider, or changing the session spend. " +
        "The estimate is a rough upper bound, not a price list.",
      inputSchema: estimateInputSchema,
      annotations: ESTIMATE_ANNOTATIONS,
      handler: async (args) => {
        let cost: CostSpec;
        switch (args.tool) {
          case "pentimento_split":
            cost = costForTool({
              tool: args.tool,
              size: args.size,
              parts: args.parts,
            });
            break;
          case "pentimento_transparent":
            cost = costForTool({
              tool: args.tool,
              size: args.size,
            });
            break;
          case "pentimento_edit":
            cost = costForTool({
              tool: args.tool,
              size: args.size,
              references: args.references,
            });
            break;
          case "pentimento_mask_edit":
            cost = costForTool({
              tool: args.tool,
              size: args.size,
            });
            break;
          case "pentimento_cutout":
            cost = costForTool({
              tool: args.tool,
              size: args.size,
              objects: args.objects,
            });
            break;
          case "pentimento_map":
            cost = costForTool({
              tool: args.tool,
              size: args.size,
              kind: args.kind,
            });
            break;
          case "pentimento_upscale":
            cost = costForTool({
              tool: args.tool,
              size: args.size,
              images: args.images,
            });
            break;
          case "pentimento_svg":
            cost = costForTool({
              tool: args.tool,
              size: args.size,
            });
            break;
        }
        const estimate = estimateOpCostUsd(cost);
        const spent = deps.budget.spent();
        const cap = deps.budget.cap();
        const remaining = deps.budget.remaining();
        return textResult(
          [
            `Estimated cost ≈ ${formatUsd(estimate)} for ${args.tool} at ${args.size}.`,
            `Session ≈ $${spent.toFixed(2)} of $${cap.toFixed(2)}; $${remaining.toFixed(2)} left.`,
            "Rough upper bound, not a price list.",
          ].join("\n"),
        );
      },
    }),
  ];
}
