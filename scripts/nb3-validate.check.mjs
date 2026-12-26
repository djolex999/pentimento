import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";

const LIB_URL = new URL("../lib/", import.meta.url).href;
const NB3_URL = new URL("../lib/nb3.ts", import.meta.url).href;

// Node's type stripping does not read tsconfig paths and requires file extensions,
// so resolve the repo's extensionless relative imports to their .ts files. Strip-only
// mode also rejects the parameter properties in Nb3Error, so transform that module.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith("./") &&
      !/\.[a-z0-9]+$/i.test(specifier) &&
      context.parentURL?.startsWith(LIB_URL)
    ) {
      return nextResolve(new URL(`${specifier}.ts`, context.parentURL).href, context);
    }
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

const { Nb3Error } = await import(NB3_URL);
const { parseNb3Request } = await import("../lib/nb3-validate.ts");

const image = { mime: "image/png", data: "abc" };
const mask = { mime: "image/png", data: "mask" };

function rejects(body, message) {
  assert.throws(
    () => parseNb3Request(body),
    (error) => {
      assert.ok(error instanceof Nb3Error);
      assert.equal(error.status, 400);
      assert.equal(error.message, message);
      return true;
    },
  );
}

// Every op has a valid body that passes through unchanged.
const validBodies = [
  {
    op: "transparent",
    prompt: "make it transparent",
    image,
    aspectRatio: "1:1",
    imageSize: "2K",
  },
  { op: "layers", prompt: "split it", image, layerCount: 4 },
  { op: "mask", prompt: "remove the sky", image, mask },
  { op: "svg", prompt: "trace this as SVG" },
  { op: "edit", prompt: "add a hat", image, references: [image], aspectRatio: "16:9" },
  { op: "cutout", prompt: "cat, dog", image },
  { op: "cutout", prompt: "", objects: ["a, b", "c"], image },
  { op: "layers", prompt: "x", image, layerCount: 6, imageSize: "4K", thinking: "minimal" },
  { op: "depth", image },
  { op: "normals", image },
  { op: "upscale", images: [image, image], imageSize: "4K" },
];

for (const body of validBodies) {
  assert.deepEqual(parseNb3Request(body), body);
}

// Bad JSON shape: null, a non-object, and a missing op.
rejects(null, "op and prompt are required");
rejects("not an object", "op and prompt are required");
rejects({}, "op and prompt are required");
rejects({ prompt: "x" }, "op and prompt are required");

// Unknown op and a non-string prompt.
rejects({ op: "unknown", prompt: "x" }, "op and prompt are required");
rejects({ op: "transparent", prompt: 42 }, "op and prompt are required");

// Prompts are required except for depth, normals, upscale and cutout.
rejects({ op: "transparent" }, "op and prompt are required");
rejects({ op: "layers", prompt: "   " }, "op and prompt are required");
rejects({ op: "svg" }, "op and prompt are required");

// edit: image, references and aspect ratio.
rejects({ op: "edit", prompt: "x" }, "edit requires an image");
rejects(
  { op: "edit", prompt: "x", image, references: Array(7).fill(image) },
  "Invalid references",
);
rejects(
  { op: "edit", prompt: "x", image, references: "nope" },
  "Invalid references",
);
rejects(
  { op: "edit", prompt: "x", image, aspectRatio: "2:1" },
  "Invalid aspect ratio",
);

// Image and mask shapes.
rejects({ op: "layers", prompt: "x", image: { mime: "image/png" } }, "Invalid image");
rejects({ op: "mask", prompt: "x", image, mask: "nope" }, "Invalid mask");

// Image ops require an image; depth and normals still allow no prompt.
rejects({ op: "cutout", prompt: "cat" }, "cutout requires image");
rejects({ op: "depth" }, "depth requires image");
rejects({ op: "normals" }, "normals requires image");

// cutout objects.
rejects(
  { op: "cutout", prompt: "a,b,c,d,e,f,g", image },
  "cutout supports at most 6 objects",
);
rejects({ op: "cutout", prompt: " , \n ", image }, "cutout needs at least one object");

rejects({ op: "cutout", objects: "cat", image }, "Invalid objects");
rejects({ op: "cutout", objects: ["cat", 1], image }, "Invalid objects");
rejects({ op: "cutout", objects: [" "], image }, "cutout needs at least one object");
rejects({ op: "cutout", objects: Array(7).fill("a, b"), image }, "cutout supports at most 6 objects");

// Parameters are checked for every op, before anything reaches a provider.
for (const layerCount of [2, 7, 3.5, NaN, "4", null]) {
  rejects({ op: "layers", prompt: "x", image, layerCount }, "layerCount must be a whole number from 3 to 6");
}
rejects({ op: "transparent", prompt: "x", imageSize: "huge" }, "Invalid image size");
rejects({ op: "transparent", prompt: "x", imageSize: ["2K"] }, "Invalid image size");
rejects({ op: "svg", prompt: "x", thinking: "ultra" }, "Invalid thinking level");
rejects({ op: "transparent", prompt: "x", aspectRatio: "99:1" }, "Invalid aspect ratio");

// upscale: image list and size.
rejects({ op: "upscale", images: [] }, "Invalid images");
rejects({ op: "upscale" }, "Invalid images");
rejects({ op: "upscale", images: Array(15).fill(image) }, "Invalid images");
rejects(
  { op: "upscale", images: [image], imageSize: "1K" },
  "upscale supports 2K or 4K",
);

console.log("nb3-validate checks passed");
