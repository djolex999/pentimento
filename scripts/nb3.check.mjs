import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";

// lib/nb3.ts uses parameter properties in Nb3Error, so strip-only mode cannot
// load it; transform that one module. The same trick is used in kie.check.mjs.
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

const {
  buildBody,
  cutoutPrompt,
  DEPTH_PROMPT,
  NORMALS_PROMPT,
  MAX_CUTOUT_OBJECTS,
  MAX_UPSCALE_IMAGES,
} = await import(NB3_URL);

const image = { mime: "image/png", data: "abc" };
const imageBlock = { type: "image", mime_type: "image/png", data: "abc" };

const oneText =
  "Extract 1 separate full-canvas transparent cutout from this image, returning one image per object in order: (1) the a. Keep each object at its original position and scale on a transparent background.";
const twoText =
  "Extract 2 separate full-canvas transparent cutouts from this image, returning one image per object in order: (1) the a and (2) the b. Keep each object at its original position and scale on a transparent background.";
const threeText =
  "Extract 3 separate full-canvas transparent cutouts from this image, returning one image per object in order: (1) the a, (2) the b, and (3) the c. Keep each object at its original position and scale on a transparent background.";

// cutout: one object.
const one = buildBody({ op: "cutout", prompt: "a", image });
assert.equal(one.model, "gemini-nano-banana-3");
assert.deepEqual(one.input[0], imageBlock);
assert.equal(one.input[1].text, oneText);
assert.deepEqual(one.generation_config, { thinking_level: "high" });
assert.deepEqual(one.response_format, {
  type: "image",
  background: "transparent",
  mime_type: "image/png",
  image_size: "2K",
});

// cutout: three objects, split on both commas and newlines.
const three = buildBody({ op: "cutout", prompt: "a, b\nc", image });
assert.equal(three.input[1].text, threeText);

// cutout: each separator works on its own.
assert.equal(
  buildBody({ op: "cutout", prompt: "a,b", image }).input[1].text,
  twoText,
);
assert.equal(
  buildBody({ op: "cutout", prompt: "a\nb", image }).input[1].text,
  twoText,
);

// cutout: blank entries are dropped and names are trimmed.
const dropped = buildBody({ op: "cutout", prompt: " a ,,\n , b ", image });
assert.equal(dropped.input[1].text, twoText);
assert.equal(cutoutPrompt([" a ", "", "b "]), twoText);
assert.equal(cutoutPrompt(["a", "b", "c"]), threeText);

// cutout: no usable object.
assert.throws(
  () => buildBody({ op: "cutout", prompt: " , \n ", image }),
  /cutout needs at least one object/,
);

// cutout: too many objects.
const tooMany = Array.from(
  { length: MAX_CUTOUT_OBJECTS + 1 },
  (_, index) => `object ${index + 1}`,
).join(",");
assert.throws(
  () => buildBody({ op: "cutout", prompt: tooMany, image }),
  new RegExp(`at most ${MAX_CUTOUT_OBJECTS} objects`),
);

// cutout: image is required.
assert.throws(
  () => buildBody({ op: "cutout", prompt: "a" }),
  /cutout requires image/,
);

// cutout: thinking can be overridden; the default is high.
assert.equal(
  buildBody({ op: "cutout", prompt: "a", image, thinking: "medium" })
    .generation_config.thinking_level,
  "medium",
);

// depth: the prompt is replaced by the constant, thinking is always high, no
// background key, and the aspect ratio and size are passed through.
const depth = buildBody({
  op: "depth",
  prompt: "this prompt must be ignored",
  image,
  aspectRatio: "16:9",
  imageSize: "4K",
});
assert.equal(depth.model, "gemini-nano-banana-3");
assert.deepEqual(depth.input[0], imageBlock);
assert.equal(depth.input[1].text, DEPTH_PROMPT);
assert.deepEqual(depth.generation_config, { thinking_level: "high" });
assert.deepEqual(depth.response_format, {
  type: "image",
  mime_type: "image/png",
  image_size: "4K",
  aspect_ratio: "16:9",
});
assert.equal("background" in depth.response_format, false);

// depth: prompt may be absent.
assert.equal(
  buildBody({ op: "depth", image }).input[1].text,
  DEPTH_PROMPT,
);
assert.throws(
  () => buildBody({ op: "depth", prompt: "" }),
  /depth requires image/,
);

// normals: the prompt is replaced by the constant, thinking is always high, no
// background key.
const normals = buildBody({
  op: "normals",
  prompt: "this prompt must be ignored",
  image,
});
assert.equal(normals.model, "gemini-nano-banana-3");
assert.deepEqual(normals.input[0], imageBlock);
assert.equal(normals.input[1].text, NORMALS_PROMPT);
assert.deepEqual(normals.generation_config, { thinking_level: "high" });
assert.deepEqual(normals.response_format, {
  type: "image",
  mime_type: "image/png",
  image_size: "2K",
});
assert.equal("background" in normals.response_format, false);
assert.throws(
  () => buildBody({ op: "normals" }),
  /normals requires image/,
);

// upscale: one image, 2K by default, and nothing else in the body.
const upscaleOne = buildBody({
  op: "upscale",
  prompt: "this prompt must be ignored",
  images: [image],
  aspectRatio: "16:9",
});
assert.equal(upscaleOne.model, "gemini-nano-banana-3");
assert.deepEqual(upscaleOne.input, [imageBlock]);
assert.deepEqual(upscaleOne.generation_config, {
  image_config: { task: "upscale" },
});
assert.deepEqual(upscaleOne.response_format, {
  type: "image",
  image_size: "2K",
  mime_type: "image/png",
});
assert.equal(upscaleOne.input.every((block) => block.type === "image"), true);
const upscaleJson = JSON.stringify(upscaleOne);
assert.equal(upscaleJson.includes("thinking_level"), false);
assert.equal(upscaleJson.includes("aspect_ratio"), false);
assert.equal(upscaleJson.includes('"text"'), false);

// upscale: input images keep their order and are the only input blocks.
const image2 = { mime: "image/jpeg", data: "def" };
const image3 = { mime: "image/webp", data: "ghi" };
const upscaleThree = buildBody({
  op: "upscale",
  prompt: "",
  images: [image, image2, image3],
});
assert.deepEqual(upscaleThree.input, [
  { type: "image", mime_type: "image/png", data: "abc" },
  { type: "image", mime_type: "image/jpeg", data: "def" },
  { type: "image", mime_type: "image/webp", data: "ghi" },
]);

// upscale: 4K is accepted.
const upscale4K = buildBody({
  op: "upscale",
  prompt: "",
  images: [image],
  imageSize: "4K",
});
assert.deepEqual(upscale4K.response_format, {
  type: "image",
  image_size: "4K",
  mime_type: "image/png",
});

// upscale: 1K is not supported by the upscale task.
assert.throws(
  () =>
    buildBody({
      op: "upscale",
      prompt: "",
      images: [image],
      imageSize: "1K",
    }),
  /upscale supports 2K or 4K/,
);

// upscale: at least one image and at most MAX_UPSCALE_IMAGES.
assert.throws(
  () => buildBody({ op: "upscale", prompt: "", images: [] }),
  /upscale requires at least one image/,
);
assert.throws(
  () => buildBody({ op: "upscale", prompt: "" }),
  /upscale requires at least one image/,
);
assert.throws(
  () =>
    buildBody({
      op: "upscale",
      prompt: "",
      images: Array(MAX_UPSCALE_IMAGES + 1).fill(image),
    }),
  new RegExp(`at most ${MAX_UPSCALE_IMAGES} images`),
);

console.log("nb3 checks passed");
