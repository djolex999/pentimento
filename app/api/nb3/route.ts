import { isImageInput } from "@/lib/image-input";
import { Nb3Error, runNb3, type Nb3Request } from "@/lib/nb3";

const OPS = ["transparent", "layers", "mask", "svg"] as const;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const b = body as Partial<Nb3Request> | null;
  if (!b || !OPS.includes(b.op as (typeof OPS)[number]) || typeof b.prompt !== "string" || !b.prompt.trim()) {
    return Response.json({ error: "op and prompt are required" }, { status: 400 });
  }
  if (b.image !== undefined && !isImageInput(b.image)) {
    return Response.json({ error: "Invalid image" }, { status: 400 });
  }
  if (b.mask !== undefined && !isImageInput(b.mask)) {
    return Response.json({ error: "Invalid mask" }, { status: 400 });
  }

  try {
    return Response.json(await runNb3(b as Nb3Request));
  } catch (e) {
    if (e instanceof Nb3Error) return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: "Unexpected error" }, { status: 500 });
  }
}
