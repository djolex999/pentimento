import assert from "node:assert/strict";
import { createRunner } from "../dist/mcp/src/runner.js";

const result = { images: [], usage: null };
function impl() {
  const calls = [];
  return {
    calls,
    runKie: async (req) => (calls.push(["kie", req.op]), result),
    runNb3: async (req) => (calls.push(["google", req.op]), result),
  };
}
const req = (op) => ({ op, prompt: "x" });

// Google by default.
{
  const i = impl();
  const run = createRunner({ GEMINI_API_KEY: "k" }, i);
  await run(req("layers"));
  await run(req("cutout"));
  assert.deepEqual(i.calls, [["google", "layers"], ["google", "cutout"]]);
}

// Kie mode: Kie ops go to Kie, the others to Google.
{
  const i = impl();
  const run = createRunner({ NB3_PROVIDER: "kie", KIE_API_KEY: "k", GEMINI_API_KEY: "g" }, i);
  for (const op of ["transparent", "layers", "edit", "depth", "upscale"]) await run(req(op));
  assert.deepEqual(i.calls, [
    ["kie", "transparent"], ["kie", "layers"], ["kie", "edit"],
    ["google", "depth"], ["google", "upscale"],
  ]);
}

// Kie only (no Gemini key): Kie ops work, Google-only ops fail clearly and never call a provider.
{
  const i = impl();
  const run = createRunner({ NB3_PROVIDER: "kie", KIE_API_KEY: "k" }, i);
  await run(req("edit"));
  for (const op of ["cutout", "depth", "normals", "upscale", "mask", "svg"]) {
    await assert.rejects(run(req(op)), new RegExp(`"${op}" operation runs on Google only.*GEMINI_API_KEY`));
  }
  assert.deepEqual(i.calls, [["kie", "edit"]]);
}

// Missing keys.
{
  const i = impl();
  await assert.rejects(createRunner({ NB3_PROVIDER: "kie" }, i)(req("layers")), /KIE_API_KEY is not set/);
  await assert.rejects(createRunner({}, i)(req("layers")), /GEMINI_API_KEY is not set.*NB3_PROVIDER=kie/);
  assert.equal(i.calls.length, 0);
}

console.log("runner checks passed");
