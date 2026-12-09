import { SUPPORTED_ASPECT_RATIOS } from "@/lib/aspect";
import { isImageInput } from "@/lib/image-input";
import { runKie } from "@/lib/kie";
import { MAX_EDIT_REFERENCES, MAX_UPSCALE_IMAGES, Nb3Error, parseCutoutObjects, runNb3, type Nb3Request } from "@/lib/nb3";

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
const KIE_OPS: ReadonlySet<Nb3Request["op"]> = new Set(["transparent", "layers", "edit"]);

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const b = body as Partial<Nb3Request> | null;
  if (!b || !OPS.includes(b.op as (typeof OPS)[number])) {
    return Response.json({ error: "op and prompt are required" }, { status: 400 });
  }
  if (b.prompt !== undefined && typeof b.prompt !== "string") {
    return Response.json({ error: "op and prompt are required" }, { status: 400 });
  }
  const prompt = typeof b.prompt === "string" ? b.prompt : "";
  const promptOptional = b.op === "depth" || b.op === "normals" || b.op === "upscale";
  if (!promptOptional && b.op !== "cutout" && !prompt.trim()) {
    return Response.json({ error: "op and prompt are required" }, { status: 400 });
  }
  if (b.op === "edit") {
    if (b.image === undefined) {
      return Response.json({ error: "edit requires an image" }, { status: 400 });
    }
    const references = b.references;
    if (
      references !== undefined &&
      (!Array.isArray(references) ||
        references.length > MAX_EDIT_REFERENCES ||
        !references.every(isImageInput))
    ) {
      return Response.json({ error: "Invalid references" }, { status: 400 });
    }
    if (
      b.aspectRatio !== undefined &&
      !SUPPORTED_ASPECT_RATIOS.includes(b.aspectRatio)
    ) {
      return Response.json({ error: "Invalid aspect ratio" }, { status: 400 });
    }
  }
  if (b.image !== undefined && !isImageInput(b.image)) {
    return Response.json({ error: "Invalid image" }, { status: 400 });
  }
  if (b.mask !== undefined && !isImageInput(b.mask)) {
    return Response.json({ error: "Invalid mask" }, { status: 400 });
  }
  if (
    (b.op === "cutout" || b.op === "depth" || b.op === "normals") &&
    b.image === undefined
  ) {
    return Response.json({ error: `${b.op} requires image` }, { status: 400 });
  }
  if (b.op === "upscale") {
    const images = b.images;
    if (
      !Array.isArray(images) ||
      images.length === 0 ||
      images.length > MAX_UPSCALE_IMAGES ||
      !images.every(isImageInput)
    ) {
      return Response.json({ error: "Invalid images" }, { status: 400 });
    }
    if (b.imageSize !== undefined && b.imageSize !== "2K" && b.imageSize !== "4K") {
      return Response.json({ error: "upscale supports 2K or 4K" }, { status: 400 });
    }
  }
  if (b.op === "cutout") {
    try {
      parseCutoutObjects(prompt);
    } catch (e) {
      if (e instanceof Nb3Error) {
        return Response.json({ error: e.message }, { status: e.status });
      }
      throw e;
    }
  }

  const req = b as Nb3Request;
  const useKie = process.env.NB3_PROVIDER === "kie" && KIE_OPS.has(req.op);

  try {
    return Response.json(useKie ? await runKie(req) : await runNb3(req));
  } catch (e) {
    if (e instanceof Nb3Error) return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: "Unexpected error" }, { status: 500 });
  }
}
