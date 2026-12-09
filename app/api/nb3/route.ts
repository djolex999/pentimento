import { Nb3Error, runNb3, type Nb3Request } from "@/lib/nb3";

const OPS = ["transparent", "layers", "mask", "svg"] as const;
const MAX_B64 = 20 * 1024 * 1024; // shortcut: ~15MB decoded per image; raise when 8K inputs are needed

function isImage(v: unknown): v is { mime: string; data: string } {
  return (
    typeof v === "object" &&
    v !== null &&
    typeof (v as { mime?: unknown }).mime === "string" &&
    typeof (v as { data?: unknown }).data === "string" &&
    (v as { data: string }).data.length <= MAX_B64
  );
}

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
  if (b.image !== undefined && !isImage(b.image)) {
    return Response.json({ error: "Invalid image" }, { status: 400 });
  }
  if (b.mask !== undefined && !isImage(b.mask)) {
    return Response.json({ error: "Invalid mask" }, { status: 400 });
  }

  try {
    return Response.json(await runNb3(b as Nb3Request));
  } catch (e) {
    if (e instanceof Nb3Error) return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: "Unexpected error" }, { status: 500 });
  }
}
