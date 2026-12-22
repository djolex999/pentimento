import { rejectForeignRequest } from "@/lib/api-guard";
import { runKie } from "@/lib/kie";
import { Nb3Error, runNb3, type Nb3Request } from "@/lib/nb3";
import { parseNb3Request } from "@/lib/nb3-validate";

const KIE_OPS: ReadonlySet<Nb3Request["op"]> = new Set(["transparent", "layers", "edit"]);

export async function POST(request: Request) {
  const rejected = rejectForeignRequest(request);
  if (rejected) return rejected;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const req = parseNb3Request(body);
    const useKie = process.env.NB3_PROVIDER === "kie" && KIE_OPS.has(req.op);
    return Response.json(useKie ? await runKie(req) : await runNb3(req));
  } catch (e) {
    if (e instanceof Nb3Error) return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: "Unexpected error" }, { status: 500 });
  }
}
