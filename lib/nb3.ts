import { GoogleGenAI } from "@google/genai";

const MODEL = "gemini-nano-banana-3";

export type Nb3Op =
  | "transparent"
  | "layers"
  | "mask"
  | "svg"
  | "edit"
  | "cutout"
  | "depth"
  | "normals"
  | "upscale";

export type Nb3Image = { mime: string; data: string };

export const MAX_EDIT_REFERENCES = 6;
export const MAX_CUTOUT_OBJECTS = 6;
export const MAX_UPSCALE_IMAGES = 14;

export const DEPTH_PROMPT =
  "Produce a metric depth map of this image using a continuous rainbow gradient: " +
  "black at 0m, dark red at 0.38m, red at 0.80m, orange at 1.28m, " +
  "yellow at 1.83m, yellow-green at 2.47m, green at 3.23m, aquamarine at 4.14m, " +
  "cyan at 5.28m, sky blue at 6.73m, blue at 8.71m, violet at 11.6m, " +
  "magenta at 16.5m, pink at 27.4m, pale pink at 50m, and white at infinity. " +
  "Blend depth smoothly without original colors, textures, or shadows. " +
  "For transparent surfaces like glass, ignore them and predict the depth " +
  "of the scene behind them.";

export const NORMALS_PROMPT =
  "Generate a camera-space 3D surface normal map aligned 1:1 with every pixel of this image " +
  "(+x right, +y up, +z toward viewer; R = (1 - nx)/2 * 255, G = (1 + ny)/2 * 255, " +
  "B = (1 + nz)/2 * 255): camera-facing (+Z) is light blue (128, 128, 255), " +
  "left-facing (-X) is pinkish red (255, 128, 128), right-facing (+X) is teal (0, 128, 128), " +
  "upward-facing (+Y) is light green (128, 255, 128), downward-facing (-Y) is purple (128, 0, 128), " +
  "tilted up+camera is pale cyan (128, 218, 218), tilted left+camera is orchid pink (218, 128, 218), " +
  "and tilted right+camera is medium blue (37, 128, 218), blending smoothly across curves " +
  "while stripping away all lighting, shadows, and textures.";

export type Nb3Request = {
  op: Nb3Op;
  prompt: string;
  image?: Nb3Image; // base image (layers, mask, edit)
  mask?: Nb3Image; // binary PNG, white = editable (mask)
  references?: Nb3Image[]; // reference images (edit)
  images?: Nb3Image[]; // inputs to upscale (1 to MAX_UPSCALE_IMAGES)
  layerCount?: number; // 3-6 (layers)
  objects?: string[]; // cutout: exact names, used instead of splitting the prompt
  aspectRatio?: string;
  imageSize?: "1K" | "2K" | "4K" | "8K";
  thinking?: "minimal" | "medium" | "high";
};

export type Nb3Usage = {
  input: number;
  output: number;
  thoughts: number;
  total: number;
};

export type Nb3Result = {
  images: Nb3Image[];
  usage: Nb3Usage | null;
  costUsd?: number;
  warning?: string; // set when only part of a paid result could be fetched
};

type ContentBlock = { type: string; data?: string; mime_type?: string };
type Step = { type: string; content?: ContentBlock[] };
type RawUsage = {
  total_input_tokens?: number;
  total_output_tokens?: number;
  total_thought_tokens?: number;
  total_tokens?: number;
};
type RawInteraction = { steps?: Step[]; usage?: RawUsage };

function toUsage(raw: RawUsage | undefined): Nb3Usage | null {
  if (!raw || typeof raw.total_tokens !== "number") return null;
  return {
    input: raw.total_input_tokens ?? 0,
    output: raw.total_output_tokens ?? 0,
    thoughts: raw.total_thought_tokens ?? 0,
    total: raw.total_tokens,
  };
}

// shortcut: `interactions` is v1beta and may not be in the SDK typings yet; cast to a minimal shape. Replace with SDK types once they ship.
type InteractionsClient = {
  interactions: {
    create(
      body: Record<string, unknown>,
      options?: { maxRetries?: number },
    ): Promise<RawInteraction>;
  };
};

export class Nb3Error extends Error {
  constructor(
    message: string,
    public status = 500,
    // True when the provider may have accepted, and so billed, the request.
    public maybeBilled = false,
  ) {
    super(message);
  }
}

function normalizeCutoutObjects(objects: string[]): string[] {
  const cleaned = objects
    .map((object) => object.replace(/\s+/g, " ").trim())
    .filter((object) => object.length > 0);
  if (cleaned.length === 0) {
    throw new Nb3Error("cutout needs at least one object", 400);
  }
  if (cleaned.length > MAX_CUTOUT_OBJECTS) {
    throw new Nb3Error(
      `cutout supports at most ${MAX_CUTOUT_OBJECTS} objects`,
      400,
    );
  }
  return cleaned;
}

export function parseCutoutObjects(prompt: string): string[] {
  return normalizeCutoutObjects(prompt.split(/[\n,]/));
}

export function cutoutPrompt(objects: string[]): string {
  const list = normalizeCutoutObjects(objects);
  const items = list.map((object, index) => `(${index + 1}) the ${object}`);
  const numbered =
    items.length === 1
      ? items[0]
      : items.length === 2
        ? `${items[0]} and ${items[1]}`
        : `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
  return `Extract ${list.length} separate full-canvas transparent cutout${list.length === 1 ? "" : "s"} from this image, returning one image per object in order: ${numbered}. Keep each object at its original position and scale on a transparent background.`;
}

function client(): InteractionsClient {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Nb3Error("GEMINI_API_KEY is not set", 500);
  return new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: "v1beta", timeout: 300_000 },
  }) as unknown as InteractionsClient;
}

function imageBlock(img: Nb3Image, referenceType?: "base_image" | "mask") {
  return {
    type: "image",
    mime_type: img.mime,
    data: img.data,
    ...(referenceType
      ? { annotations: [{ type: "image_metadata", reference_type: referenceType }] }
      : {}),
  };
}

export function editPrompt(prompt: string, referenceCount: number): string {
  const references =
    referenceCount === 1
      ? " Image 2 is a reference image."
      : referenceCount > 1
        ? ` Images 2 to ${referenceCount + 1} are reference images.`
        : "";
  return `Image 1 is the picture to edit.${references} ${prompt.trim()} Keep everything else in Image 1 unchanged.`;
}

export function buildBody(req: Nb3Request): Record<string, unknown> {
  const thinking = req.thinking ?? "medium";
  const size = req.imageSize ?? "2K";

  switch (req.op) {
    case "transparent":
      return {
        model: MODEL,
        input: req.prompt,
        generation_config: { thinking_level: thinking },
        response_format: {
          type: "image",
          background: "transparent",
          mime_type: "image/png",
          image_size: size,
          ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
        },
      };
    case "layers": {
      if (!req.image) throw new Nb3Error("layers requires image", 400);
      const n = Math.min(6, Math.max(3, req.layerCount ?? 4));
      return {
        model: MODEL,
        input: [
          imageBlock(req.image),
          {
            type: "text",
            text:
              `Decompose this image into ${n} separate full-canvas registered layers, keeping every element at its EXACT original pixel coordinates and scale (do not re-center, enlarge, or crop any layer). ` +
              `Layer 1 is the clean, fully inpainted background with all foreground elements removed; the others are isolated elements on a transparent background. ${req.prompt}`,
          },
        ],
        generation_config: { thinking_level: "high" },
        response_format: {
          type: "image",
          mime_type: "image/png",
          image_size: size,
          ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
        },
      };
    }
    case "cutout": {
      if (!req.image) throw new Nb3Error("cutout requires image", 400);
      return {
        model: MODEL,
        input: [
          imageBlock(req.image),
          { type: "text", text: cutoutPrompt(req.objects ?? parseCutoutObjects(req.prompt)) },
        ],
        generation_config: { thinking_level: req.thinking ?? "high" },
        response_format: {
          type: "image",
          background: "transparent",
          mime_type: "image/png",
          image_size: size,
          ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
        },
      };
    }
    case "depth":
    case "normals": {
      if (!req.image) throw new Nb3Error(`${req.op} requires image`, 400);
      return {
        model: MODEL,
        input: [
          imageBlock(req.image),
          {
            type: "text",
            text: req.op === "depth" ? DEPTH_PROMPT : NORMALS_PROMPT,
          },
        ],
        generation_config: { thinking_level: "high" },
        response_format: {
          type: "image",
          mime_type: "image/png",
          image_size: size,
          ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
        },
      };
    }
    case "edit": {
      if (!req.image) throw new Nb3Error("edit requires image", 400);
      const references = req.references ?? [];
      if (references.length > MAX_EDIT_REFERENCES) {
        throw new Nb3Error(
          `edit supports at most ${MAX_EDIT_REFERENCES} reference images`,
          400,
        );
      }
      return {
        model: MODEL,
        input: [
          imageBlock(req.image),
          ...references.map((reference) => imageBlock(reference)),
          { type: "text", text: editPrompt(req.prompt, references.length) },
        ],
        generation_config: { thinking_level: thinking },
        response_format: {
          type: "image",
          mime_type: "image/png",
          image_size: size,
          ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
        },
      };
    }
    case "upscale": {
      const images = req.images ?? [];
      if (images.length === 0) {
        throw new Nb3Error("upscale requires at least one image", 400);
      }
      if (images.length > MAX_UPSCALE_IMAGES) {
        throw new Nb3Error(
          `upscale supports at most ${MAX_UPSCALE_IMAGES} images`,
          400,
        );
      }
      if (size !== "2K" && size !== "4K") {
        throw new Nb3Error("upscale supports 2K or 4K", 400);
      }
      return {
        model: MODEL,
        input: images.map((img) => imageBlock(img)),
        generation_config: { image_config: { task: "upscale" } },
        response_format: {
          type: "image",
          image_size: size,
          mime_type: "image/png",
        },
      };
    }
    case "mask":
      if (!req.image || !req.mask) throw new Nb3Error("mask requires image and mask", 400);
      if (req.mask.mime !== "image/png") throw new Nb3Error("mask must be image/png", 400);
      return {
        model: MODEL,
        input: [
          imageBlock(req.image, "base_image"),
          imageBlock(req.mask, "mask"),
          { type: "text", text: req.prompt },
        ],
        response_modalities: ["text", "image"],
        generation_config: { thinking_level: thinking },
        response_format: { type: "image", mime_type: "image/png", image_size: size },
      };
    case "svg":
      return {
        model: MODEL,
        input: req.prompt,
        response_modalities: ["text", "image"],
        generation_config: {
          image_config: { task: "svg_layering" },
          thinking_level: thinking,
        },
        response_format: {
          type: "image",
          image_size: size,
          ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
        },
      };
  }
}

// A 4xx answer means the request was refused before any generation ran.
function isRejection(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 408;
}

export async function runNb3(req: Nb3Request): Promise<Nb3Result> {
  let interaction: RawInteraction;
  try {
    // The SDK resends a failed request up to 4 times by default, also after a
    // timeout, and each resend can be billed as a new generation.
    interaction = await client().interactions.create(buildBody(req), {
      maxRetries: 0,
    });
  } catch (e) {
    if (e instanceof Nb3Error) throw e;
    const msg = e instanceof Error ? e.message : "unknown error";
    throw new Nb3Error(`Gemini request failed: ${msg}`, 502, !isRejection(e));
  }

  const images: Nb3Image[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const block of step.content ?? []) {
      if (block.type === "image" && block.data) {
        images.push({ mime: block.mime_type ?? "image/png", data: block.data });
      }
    }
  }
  if (images.length === 0) {
    throw new Nb3Error("Model returned no images", 502, true);
  }
  return { images, usage: toUsage(interaction.usage) };
}
