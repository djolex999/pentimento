import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";

// Node's type stripping does not read tsconfig paths and requires file
// extensions, and strip-only mode rejects the parameter properties in
// Nb3Error; resolve extensionless relative imports and transform that module.
const LIB_URL = new URL("../lib/", import.meta.url).href;
const NB3_URL = new URL("../lib/nb3.ts", import.meta.url).href;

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

const { buildKieInput, isHttpsUrl, assertKieMime } = await import("../lib/kie.ts");
const { buildBody, editPrompt, MAX_EDIT_REFERENCES } = await import(NB3_URL);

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

// edit: Kie input uses the base image then references, in order.
const reference1 = { mime: "image/jpeg", data: "ref-1" };
const reference2 = { mime: "image/png", data: "ref-2" };
const editPromptText = "  make the sky pink  ";
const editUrls = [
  "https://example.test/base.png",
  "https://example.test/ref-1.jpg",
  "https://example.test/ref-2.png",
];

const edit = buildKieInput(
  {
    op: "edit",
    prompt: editPromptText,
    image,
    references: [reference1, reference2],
  },
  editUrls,
);
assert.equal(edit.model, "nano-banana-3");
assert.deepEqual(edit.input, {
  prompt: editPrompt(editPromptText, 2),
  image_input: editUrls,
  resolution: "2K",
  aspect_ratio: "auto",
});

const editWithAspect = buildKieInput(
  {
    op: "edit",
    prompt: "add a hat",
    image,
    aspectRatio: "3:2",
    imageSize: "4K",
  },
  ["https://example.test/base.png"],
);
assert.deepEqual(editWithAspect.input, {
  prompt: editPrompt("add a hat", 0),
  image_input: ["https://example.test/base.png"],
  resolution: "4K",
  aspect_ratio: "3:2",
});

// editPrompt names the base image, any references, then the prompt.
assert.equal(
  editPrompt("Make it blue", 0),
  "Image 1 is the picture to edit. Make it blue Keep everything else in Image 1 unchanged.",
);
assert.equal(
  editPrompt("Make it blue", 1),
  "Image 1 is the picture to edit. Image 2 is a reference image. Make it blue Keep everything else in Image 1 unchanged.",
);
assert.equal(
  editPrompt("Make it blue", 3),
  "Image 1 is the picture to edit. Images 2 to 4 are reference images. Make it blue Keep everything else in Image 1 unchanged.",
);

// Kie accepts PNG and JPEG only; the error names the offending mime.
assert.throws(
  () => assertKieMime({ mime: "image/webp", data: "abc" }),
  /image\/webp/,
);
assert.doesNotThrow(() => assertKieMime({ mime: "image/png", data: "abc" }));
assert.doesNotThrow(() => assertKieMime({ mime: "image/jpeg", data: "abc" }));

// edit: Google body puts the image blocks in order, then the instruction text.
const baseImage = { mime: "image/png", data: "base" };
const googleEdit = buildBody({
  op: "edit",
  prompt: "turn the sky pink",
  image: baseImage,
  references: [reference1, reference2],
  aspectRatio: "3:2",
});
assert.equal(googleEdit.model, "gemini-nano-banana-3");
assert.deepEqual(googleEdit.input, [
  { type: "image", mime_type: "image/png", data: "base" },
  { type: "image", mime_type: "image/jpeg", data: "ref-1" },
  { type: "image", mime_type: "image/png", data: "ref-2" },
  { type: "text", text: editPrompt("turn the sky pink", 2) },
]);
assert.deepEqual(googleEdit.generation_config, { thinking_level: "medium" });
assert.deepEqual(googleEdit.response_format, {
  type: "image",
  mime_type: "image/png",
  image_size: "2K",
  aspect_ratio: "3:2",
});

assert.throws(
  () => buildBody({ op: "edit", prompt: "no image" }),
  /edit requires image/,
);
assert.throws(
  () =>
    buildBody({
      op: "edit",
      prompt: "too many references",
      image: baseImage,
      references: Array(MAX_EDIT_REFERENCES + 1).fill(baseImage),
    }),
  /at most 6 reference images/,
);

console.log("kie checks passed");
