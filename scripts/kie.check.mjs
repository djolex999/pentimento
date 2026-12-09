import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";

// lib/kie.ts imports "@/lib/nb3": Node's type stripping does not read tsconfig
// paths, and strip-only mode rejects the parameter properties in Nb3Error, so
// resolve the alias and transform that one module instead.
const NB3_URL = new URL("../lib/nb3.ts", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/nb3") return nextResolve(NB3_URL, context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === NB3_URL) {
      const source = readFileSync(new URL(url), "utf8");
      return {
        format: "module",
        source: stripTypeScriptTypes(source, {
          mode: "transform",
          sourceUrl: url,
        }),
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const { buildKieInput, isHttpsUrl } = await import("../lib/kie.ts");

const image = { mime: "image/png", data: "abc" };

const transparent = buildKieInput(
  { op: "transparent", prompt: "remove the lamp" },
  [],
);
assert.equal(transparent.model, "nano-banana-3");
assert.deepEqual(transparent.input, {
  prompt: "remove the lamp",
  resolution: "2K",
  aspect_ratio: "auto",
  background: "transparent",
});

const transparentWithImage = buildKieInput(
  {
    op: "transparent",
    prompt: "cut out the chair",
    aspectRatio: "16:9",
    imageSize: "4K",
    image,
  },
  ["https://example.test/chair.png"],
);
assert.deepEqual(transparentWithImage.input, {
  prompt: "cut out the chair",
  resolution: "4K",
  aspect_ratio: "16:9",
  background: "transparent",
  image_input: ["https://example.test/chair.png"],
});

const layers = buildKieInput(
  {
    op: "layers",
    prompt: "split into parts",
    image,
    imageSize: "1K",
    layerCount: 6,
    thinking: "high",
  },
  ["https://example.test/base.png"],
);
assert.equal(layers.model, "nano-banana-3-layer-decomposition");
// layerCount and thinking are not supported by Kie and must not be sent.
assert.deepEqual(layers.input, {
  image_url: "https://example.test/base.png",
  prompt: "split into parts",
  resolution: "1K",
});

assert.throws(
  () => buildKieInput({ op: "layers", prompt: "no image" }, []),
  /layers requires image/,
);

assert.equal(
  buildKieInput({ op: "transparent", prompt: "8K", imageSize: "8K" }, []).input
    .resolution,
  "4K",
);

assert.equal(isHttpsUrl("https://example.test/result.png"), true);
assert.equal(isHttpsUrl("http://example.test/result.png"), false);
assert.equal(isHttpsUrl("not a url"), false);

console.log("kie checks passed");
