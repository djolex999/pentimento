import { AnalyzeError, analyzeImage } from "@/lib/analyze";
import { rejectForeignRequest } from "@/lib/api-guard";
import { isImageInput } from "@/lib/image-input";

const MAX_PROMPT_CHARS = 4000;

export async function POST(request: Request) {
  const rejected = rejectForeignRequest(request);
  if (rejected) return rejected;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { image, prompt } = (body ?? {}) as { image?: unknown; prompt?: unknown };
  if (!isImageInput(image)) {
    return Response.json({ error: "A valid image is required" }, { status: 400 });
  }
  if (prompt !== undefined && (typeof prompt !== "string" || prompt.length > MAX_PROMPT_CHARS)) {
    return Response.json({ error: "Invalid prompt" }, { status: 400 });
  }

  try {
    return Response.json(await analyzeImage(image, prompt));
  } catch (e) {
    if (e instanceof AnalyzeError) {
      return Response.json({ error: e.message }, { status: e.status });
    }
    return Response.json({ error: "Unexpected error" }, { status: 500 });
  }
}
