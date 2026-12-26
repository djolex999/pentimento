import { SUPPORTED_ASPECT_RATIOS } from "./aspect";
import { isImageInput } from "./image-input";
import {
  MAX_EDIT_REFERENCES,
  MAX_UPSCALE_IMAGES,
  Nb3Error,
  cutoutPrompt,
  parseCutoutObjects,
  type Nb3Request,
} from "./nb3";

const OPS = [
  "transparent",
  "layers",
  "mask",
  "svg",
  "edit",
  "cutout",
  "depth",
  "normals",
  "upscale",
] as const;

const IMAGE_SIZES: readonly unknown[] = ["1K", "2K", "4K", "8K"];
const THINKING_LEVELS: readonly unknown[] = ["minimal", "medium", "high"];

export function parseNb3Request(body: unknown): Nb3Request {
  const b = body as Partial<Nb3Request> | null;
  if (!b || !OPS.includes(b.op as (typeof OPS)[number])) {
    throw new Nb3Error("op and prompt are required", 400);
  }
  if (b.prompt !== undefined && typeof b.prompt !== "string") {
    throw new Nb3Error("op and prompt are required", 400);
  }
  const prompt = typeof b.prompt === "string" ? b.prompt : "";
  const promptOptional = b.op === "depth" || b.op === "normals" || b.op === "upscale";
  if (!promptOptional && b.op !== "cutout" && !prompt.trim()) {
    throw new Nb3Error("op and prompt are required", 400);
  }
  if (b.op === "edit") {
    if (b.image === undefined) {
      throw new Nb3Error("edit requires an image", 400);
    }
    const references = b.references;
    if (
      references !== undefined &&
      (!Array.isArray(references) ||
        references.length > MAX_EDIT_REFERENCES ||
        !references.every(isImageInput))
    ) {
      throw new Nb3Error("Invalid references", 400);
    }
  }
  if (
    b.aspectRatio !== undefined &&
    !SUPPORTED_ASPECT_RATIOS.includes(b.aspectRatio)
  ) {
    throw new Nb3Error("Invalid aspect ratio", 400);
  }
  if (b.imageSize !== undefined && !IMAGE_SIZES.includes(b.imageSize)) {
    throw new Nb3Error("Invalid image size", 400);
  }
  if (b.thinking !== undefined && !THINKING_LEVELS.includes(b.thinking)) {
    throw new Nb3Error("Invalid thinking level", 400);
  }
  if (
    b.layerCount !== undefined &&
    (!Number.isInteger(b.layerCount) || b.layerCount < 3 || b.layerCount > 6)
  ) {
    throw new Nb3Error("layerCount must be a whole number from 3 to 6", 400);
  }
  if (b.image !== undefined && !isImageInput(b.image)) {
    throw new Nb3Error("Invalid image", 400);
  }
  if (b.mask !== undefined && !isImageInput(b.mask)) {
    throw new Nb3Error("Invalid mask", 400);
  }
  if (
    (b.op === "cutout" || b.op === "depth" || b.op === "normals") &&
    b.image === undefined
  ) {
    throw new Nb3Error(`${b.op} requires image`, 400);
  }
  if (b.op === "upscale") {
    const images = b.images;
    if (
      !Array.isArray(images) ||
      images.length === 0 ||
      images.length > MAX_UPSCALE_IMAGES ||
      !images.every(isImageInput)
    ) {
      throw new Nb3Error("Invalid images", 400);
    }
    if (b.imageSize !== undefined && b.imageSize !== "2K" && b.imageSize !== "4K") {
      throw new Nb3Error("upscale supports 2K or 4K", 400);
    }
  }
  if (b.op === "cutout") {
    if (b.objects === undefined) {
      parseCutoutObjects(prompt);
    } else {
      if (
        !Array.isArray(b.objects) ||
        !b.objects.every((object) => typeof object === "string")
      ) {
        throw new Nb3Error("Invalid objects", 400);
      }
      cutoutPrompt(b.objects); // throws on none or too many
    }
  }

  return b as Nb3Request;
}
