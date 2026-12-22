import { runKie } from "../../lib/kie";
import { Nb3Error, runNb3, type Nb3Request, type Nb3Result } from "../../lib/nb3";

const KIE_OPS: ReadonlySet<Nb3Request["op"]> = new Set([
  "transparent",
  "layers",
  "edit",
]);

export type RunnerImpl = {
  runKie: (req: Nb3Request) => Promise<Nb3Result>;
  runNb3: (req: Nb3Request) => Promise<Nb3Result>;
};

// Same provider rule as app/api/nb3/route.ts: Kie where it supports the op
// (only when NB3_PROVIDER=kie), Google otherwise. A missing key fails here,
// before any provider call, with a message that says which tools need which key.
export function createRunner(
  env: Record<string, string | undefined>,
  impl: RunnerImpl = { runKie, runNb3 },
): (req: Nb3Request) => Promise<Nb3Result> {
  return async (req) => {
    const kieMode = env.NB3_PROVIDER === "kie";
    if (kieMode && KIE_OPS.has(req.op)) {
      if (!env.KIE_API_KEY) {
        throw new Nb3Error(
          "KIE_API_KEY is not set. Set it in the server's env, or unset NB3_PROVIDER to use Google.",
        );
      }
      return impl.runKie(req);
    }
    if (!env.GEMINI_API_KEY) {
      throw new Nb3Error(
        kieMode
          ? `The "${req.op}" operation runs on Google only (Kie supports transparent, split and edit). Set GEMINI_API_KEY to use it.`
          : "GEMINI_API_KEY is not set. Set it, or set NB3_PROVIDER=kie and KIE_API_KEY to run transparent, split and edit through Kie.",
      );
    }
    return impl.runNb3(req);
  };
}
