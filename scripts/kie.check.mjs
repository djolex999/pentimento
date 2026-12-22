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

const { buildKieInput, isHttpsUrl, assertKieMime, runKie } = await import("../lib/kie.ts");
const { buildBody, editPrompt, MAX_EDIT_REFERENCES, runNb3 } = await import(NB3_URL);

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

// --- runKie and runNb3 against fakes: a paid result must survive network trouble ---
const realFetch = globalThis.fetch;
const realSetTimeout = globalThis.setTimeout;
process.env.KIE_API_KEY = "fake";
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const done = (urls) =>
  json({ code: 200, data: { state: "success", creditsConsumed: 4, resultJson: JSON.stringify({ resultUrls: urls }) } });

async function withKie({ create, status, download }, check) {
  const seen = { create: 0, status: 0, download: 0 };
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("createTask")) return create ? create(++seen.create) : (seen.create++, json({ code: 200, data: { taskId: "T1" } }));
    if (u.includes("recordInfo")) return status(++seen.status);
    seen.download += 1;
    return download ? download(u) : new Response("img", { headers: { "content-type": "image/png" } });
  };
  // Run the waits between attempts at once.
  globalThis.setTimeout = (fn) => realSetTimeout(fn, 0);
  try {
    await check(() => runKie({ op: "transparent", prompt: "x" }), seen);
  } finally {
    globalThis.fetch = realFetch;
    globalThis.setTimeout = realSetTimeout;
  }
}
const billed = (pattern, maybeBilled) => (error) => {
  assert.match(error.message, pattern);
  assert.equal(error.maybeBilled, maybeBilled);
  return true;
};
const URLS = ["https://x/a.png", "https://x/b.png"];

// Three different blips in a row, then success.
await withKie(
  {
    status: (n) => {
      if (n === 1) return new Response("<html>", { status: 502 });
      if (n === 2) throw new TypeError("fetch failed");
      return n === 3 ? json({ code: 500, msg: "busy" }) : done(URLS);
    },
  },
  async (run, seen) => {
    const result = await run();
    assert.equal(result.images.length, 2);
    assert.equal(result.costUsd, 0.02);
    assert.equal(result.warning, undefined);
    assert.equal(seen.create, 1, "the paid task must be created once");
  },
);
// Gives up after 5 failures in a row, naming the task.
await withKie({ status: () => new Response("", { status: 503 }) }, async (run, seen) => {
  await assert.rejects(run(), billed(/Kie task T1/, true));
  assert.equal(seen.status, 5);
});
// A refusal is not retried.
await withKie({ status: () => json({ code: 401, msg: "bad key" }) }, async (run, seen) => {
  await assert.rejects(run(), billed(/bad key.*T1/, true));
  assert.equal(seen.status, 1);
});
// One image cannot be downloaded: the other is kept and the link is reported.
await withKie(
  {
    status: () => done(URLS),
    download: (u) => (u.endsWith("b.png") ? new Response("", { status: 503 }) : new Response("img")),
  },
  async (run, seen) => {
    const result = await run();
    assert.equal(result.images.length, 1);
    assert.match(result.warning, /1 of 2 .*T1.*https:\/\/x\/b\.png/);
    assert.equal(seen.download, 4);
  },
);
await withKie({ status: () => done(URLS), download: () => new Response("", { status: 404 }) }, async (run) => {
  await assert.rejects(run(), billed(/no image could be downloaded.*a\.png.*b\.png/, true));
});
// Task creation is never resent; only a clear refusal counts as free.
await withKie({ create: () => json({ code: 402, msg: "no credits" }) }, async (run) => {
  await assert.rejects(run(), billed(/no credits/, false));
});
await withKie({ create: () => { throw new TypeError("socket closed"); } }, async (run, seen) => {
  await assert.rejects(run(), billed(/socket closed/, true));
  assert.equal(seen.create, 1);
});

// Google: the SDK must not resend a paid request, and a 4xx is free.
process.env.GEMINI_API_KEY = "fake";
for (const [status, maybeBilled] of [[400, false], [429, false], [503, true]]) {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return json({ error: { message: "m", code: status } }, status);
  };
  try {
    await assert.rejects(runNb3({ op: "transparent", prompt: "x" }), billed(/Gemini request failed/, maybeBilled));
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(calls, 1, `HTTP ${status} must be sent once`);
}

console.log("kie checks passed");
