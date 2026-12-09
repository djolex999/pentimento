import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nearestAspectRatio } from "../dist/lib/aspect.js";
import { estimateCostUsd } from "../dist/lib/cost.js";
import { createBudget, estimateOpCostUsd } from "../dist/mcp/src/budget.js";
import { createPathGuard } from "../dist/mcp/src/paths.js";
import { createTools } from "../dist/mcp/src/tools.js";

// --- image fixtures ---------------------------------------------------------

function png(width, height) {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8; // bit depth
  bytes[25] = 6; // RGBA
  return bytes;
}

function jpeg(width, height) {
  const bytes = Buffer.alloc(21);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xc0;
  bytes.writeUInt16BE(17, 4);
  bytes[6] = 8;
  bytes.writeUInt16BE(height, 7);
  bytes.writeUInt16BE(width, 9);
  bytes[11] = 3; // component count
  return bytes;
}

const RESULT = { mime: "image/png", data: png(4, 3).toString("base64") };
const DEFAULT_RESULT = { images: [RESULT], usage: null };

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "pentimento-tools-"));
const root = path.join(tmp, "root");
const outside = path.join(tmp, "outside");
const outDir = path.join(root, "out");

try {
  await fs.mkdir(root);
  await fs.mkdir(outside);

  const inputPng = png(1000, 750);
  const inputPath = path.join(root, "photo.png");
  await fs.writeFile(inputPath, inputPng);

  const editPng = png(1000, 900);
  const editPath = path.join(root, "edit.png");
  await fs.writeFile(editPath, editPng);

  const jpgBytes = jpeg(400, 300);
  const jpgPath = path.join(root, "reference.jpg");
  await fs.writeFile(jpgPath, jpgBytes);

  const maskPng = png(1000, 750);
  const maskPath = path.join(root, "mask.png");
  await fs.writeFile(maskPath, maskPng);

  const maskJpg = jpeg(1000, 750);
  const maskJpgPath = path.join(root, "mask.jpg");
  await fs.writeFile(maskJpgPath, maskJpg);

  const outsidePath = path.join(outside, "outside.png");
  await fs.writeFile(outsidePath, png(10, 10));

  const gifPath = path.join(root, "file.gif");
  await fs.writeFile(gifPath, Buffer.from([0x47, 0x49, 0x46]));

  const sevenPaths = [];
  for (let index = 0; index < 7; index += 1) {
    const filePath = path.join(root, `extra-${index}.png`);
    await fs.writeFile(filePath, png(10, 10));
    sevenPaths.push(filePath);
  }

  const fifteenPaths = [];
  for (let index = 0; index < 15; index += 1) {
    const filePath = path.join(root, `upscale-${index}.png`);
    await fs.writeFile(filePath, png(10, 10));
    fifteenPaths.push(filePath);
  }

  // --- harness --------------------------------------------------------------

  function makeHarness(options = {}) {
    const calls = [];
    const runner = async (req) => {
      calls.push(req);
      if (options.runner) return options.runner(req);
      return options.result ?? DEFAULT_RESULT;
    };
    const budget = options.budget ?? createBudget(options.cap ?? 1);
    const guard =
      options.guard ?? createPathGuard({ allowedDirs: options.allowedDirs ?? [root] });
    const tools = createTools({
      runner,
      budget,
      guard,
      defaultOutDir: options.defaultOutDir ?? outDir,
      progressIntervalMs: options.progressIntervalMs,
    });
    return { tools, calls, budget, guard };
  }

  function tool(harness, name) {
    const found = harness.tools.find((candidate) => candidate.name === name);
    assert.ok(found, `missing tool ${name}`);
    return found;
  }

  function fakeExtra(overrides = {}) {
    return {
      signal: new AbortController().signal,
      _meta: {},
      sendNotification: async () => {},
      ...overrides,
    };
  }

  async function call(harness, name, args, extra = fakeExtra()) {
    return tool(harness, name).handler(args, extra);
  }

  function textOf(result) {
    return result.content.map((part) => part.text).join("\n");
  }

  function uniqueOut(name) {
    return path.join(root, name);
  }

  // --- exact Nb3Request per tool -------------------------------------------

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_split", {
      path: inputPath,
      parts: 3,
      prompt: "  sky  ",
      size: "1K",
      outputDir: uniqueOut("split-out"),
    });
    assert.equal(result.isError, undefined, textOf(result));
    const request = harness.calls[0];
    assert.equal(request.op, "layers");
    assert.equal(request.prompt, "sky");
    assert.deepEqual(request.image, {
      mime: "image/png",
      data: inputPng.toString("base64"),
    });
    assert.equal(request.image.data.length, inputPng.toString("base64").length);
    assert.equal(request.layerCount, 3);
    assert.equal(request.imageSize, "1K");
    assert.equal(request.thinking, "medium");
    assert.ok(!("aspectRatio" in request));
    assert.ok(!("mask" in request));
    assert.ok(!("references" in request));
    assert.match(textOf(result), /Warning: asked for 3 image\(s\), got 1\./);
  }

  {
    const harness = makeHarness();
    await call(harness, "pentimento_split", {
      path: inputPath,
      prompt: "split it",
      outputDir: uniqueOut("split-defaults"),
    });
    const request = harness.calls[0];
    assert.equal(request.layerCount, 4);
    assert.equal(request.imageSize, "2K");
    assert.equal(request.prompt, "split it");
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_transparent", {
      prompt: " a red fox ",
      size: "4K",
      aspectRatio: "16:9",
      outputDir: uniqueOut("transparent-out"),
    });
    assert.equal(result.isError, undefined, textOf(result));
    const request = harness.calls[0];
    assert.equal(request.op, "transparent");
    assert.equal(request.prompt, "a red fox");
    assert.equal(request.imageSize, "4K");
    assert.equal(request.aspectRatio, "16:9");
    assert.equal(request.thinking, "medium");
    assert.ok(!("image" in request));
  }

  {
    const harness = makeHarness();
    await call(harness, "pentimento_transparent", {
      prompt: "x",
      outputDir: uniqueOut("transparent-defaults"),
    });
    assert.equal(harness.calls[0].imageSize, "2K");
    assert.ok(!("aspectRatio" in harness.calls[0]));
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_edit", {
      path: editPath,
      prompt: "  make it blue ",
      references: [jpgPath],
      size: "2K",
      outputDir: uniqueOut("edit-out"),
    });
    assert.equal(result.isError, undefined, textOf(result));
    const request = harness.calls[0];
    assert.equal(request.op, "edit");
    assert.equal(request.prompt, "make it blue");
    assert.deepEqual(request.image, {
      mime: "image/png",
      data: editPng.toString("base64"),
    });
    assert.equal(request.references.length, 1);
    assert.deepEqual(request.references[0], {
      mime: "image/jpeg",
      data: jpgBytes.toString("base64"),
    });
    assert.equal(request.aspectRatio, nearestAspectRatio(1000, 900).ratio);
    assert.equal(request.aspectRatio, "1:1");
    assert.equal(request.imageSize, "2K");
    assert.equal(request.thinking, "medium");
    assert.match(textOf(result), /Returned size: 4x3\./);
    assert.match(
      textOf(result),
      /was snapped to 1:1; the result is not resized/,
    );
  }

  {
    const harness = makeHarness();
    await call(harness, "pentimento_edit", {
      path: inputPath,
      prompt: "x",
      outputDir: uniqueOut("edit-empty-refs"),
    });
    const request = harness.calls[0];
    assert.deepEqual(request.references, []);
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_mask_edit", {
      path: inputPath,
      maskPath,
      prompt: " replace the sky ",
      size: "2K",
      outputDir: uniqueOut("mask-out"),
    });
    assert.equal(result.isError, undefined, textOf(result));
    const request = harness.calls[0];
    assert.equal(request.op, "mask");
    assert.equal(request.prompt, "replace the sky");
    assert.equal(request.image.mime, "image/png");
    assert.deepEqual(request.mask, {
      mime: "image/png",
      data: maskPng.toString("base64"),
    });
    assert.equal(request.imageSize, "2K");
    assert.equal(request.thinking, "medium");
    assert.ok(!("aspectRatio" in request));
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_cutout", {
      path: inputPath,
      objects: ["cat", "dog"],
      size: "2K",
      outputDir: uniqueOut("cutout-out"),
    });
    assert.equal(result.isError, undefined, textOf(result));
    const request = harness.calls[0];
    assert.equal(request.op, "cutout");
    assert.equal(request.prompt, "cat, dog");
    assert.equal(request.image.mime, "image/png");
    assert.equal(request.aspectRatio, nearestAspectRatio(1000, 750).ratio);
    assert.equal(request.aspectRatio, "4:3");
    assert.equal(request.imageSize, "2K");
    assert.equal(request.thinking, "medium");
    assert.match(textOf(result), /Warning: asked for 2 image\(s\), got 1\./);
  }

  for (const kind of ["depth", "normals"]) {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_map", {
      path: inputPath,
      kind,
      size: "2K",
      outputDir: uniqueOut(`map-${kind}`),
    });
    assert.equal(result.isError, undefined, textOf(result));
    const request = harness.calls[0];
    assert.equal(request.op, kind);
    assert.equal(request.prompt, "");
    assert.equal(request.image.mime, "image/png");
    assert.equal(request.aspectRatio, nearestAspectRatio(1000, 750).ratio);
    assert.equal(request.imageSize, "2K");
    assert.equal(request.thinking, "high");
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_upscale", {
      paths: [inputPath, jpgPath],
      size: "4K",
      outputDir: uniqueOut("upscale-out"),
    });
    assert.equal(result.isError, undefined, textOf(result));
    const request = harness.calls[0];
    assert.equal(request.op, "upscale");
    assert.equal(request.prompt, "");
    assert.equal(request.imageSize, "4K");
    assert.equal(request.images.length, 2);
    assert.deepEqual(request.images[0], {
      mime: "image/png",
      data: inputPng.toString("base64"),
    });
    assert.deepEqual(request.images[1], {
      mime: "image/jpeg",
      data: jpgBytes.toString("base64"),
    });
    assert.ok(!("image" in request));
    assert.ok(!("layerCount" in request));
    assert.ok(!("aspectRatio" in request));
    assert.ok(!("thinking" in request));
    assert.match(textOf(result), /Warning: asked for 2 image\(s\), got 1\./);
  }

  {
    const harness = makeHarness();
    await call(harness, "pentimento_upscale", {
      paths: [inputPath],
      outputDir: uniqueOut("upscale-defaults"),
    });
    assert.equal(harness.calls[0].imageSize, "2K");
  }

  // --- returned mime decides the output extension ---------------------------

  {
    const harness = makeHarness({
      result: {
        images: [{ mime: "image/jpeg", data: jpeg(8, 6).toString("base64") }],
        usage: null,
      },
    });
    const dir = uniqueOut("jpeg-out");
    const result = await call(harness, "pentimento_transparent", {
      prompt: "x",
      outputDir: dir,
    });
    assert.equal(result.isError, undefined, textOf(result));
    assert.deepEqual(await fs.readdir(dir), ["image-transparent-1.jpg"]);
    assert.match(textOf(result), /8x6/);
  }

  // --- invalid input per tool ----------------------------------------------

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_split", { path: outsidePath });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /outside the allowed folders/);
    assert.equal(harness.calls.length, 0);
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_transparent", { prompt: "   " });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /op and prompt are required/);
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_edit", {
      path: gifPath,
      prompt: "x",
    });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /Only PNG and JPEG files are supported/);
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_edit", {
      path: inputPath,
      prompt: "x",
      references: sevenPaths,
    });
    assert.equal(result.isError, true);
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_mask_edit", {
      path: inputPath,
      maskPath: maskJpgPath,
      prompt: "x",
    });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /mask must be a PNG/i);
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_cutout", {
      path: inputPath,
      objects: ["a", "b", "c", "d", "e", "f", "g"],
    });
    assert.equal(result.isError, true);
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_map", {
      path: outsidePath,
      kind: "depth",
    });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /outside the allowed folders/);
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_upscale", {
      paths: fifteenPaths,
    });
    assert.equal(result.isError, true);
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_upscale", {
      paths: [inputPath],
      size: "1K",
    });
    assert.equal(result.isError, true);
  }

  // --- budget ---------------------------------------------------------------

  {
    const harness = makeHarness();
    const badOut = path.join(outside, "should-not-exist");
    const result = await call(harness, "pentimento_split", {
      path: inputPath,
      prompt: "split it",
      outputDir: badOut,
    });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /outside the allowed folders/);
    assert.equal(harness.calls.length, 0, "a bad outputDir must not reach the paid runner");
    assert.equal(harness.budget.spent(), 0);
    await assert.rejects(fs.stat(badOut), "a bad outputDir must not be created");
  }

  {
    const harness = makeHarness({ cap: 0.0001 });
    const result = await call(harness, "pentimento_split", {
      path: inputPath,
      prompt: "split it",
      outputDir: uniqueOut("refused-out"),
    });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /Refused:/);
    assert.equal(harness.calls.length, 0, "a refused call must not reach the runner");
    assert.equal(harness.budget.spent(), 0);
  }

  {
    const harness = makeHarness({
      runner: async () => ({ images: [RESULT], usage: null, costUsd: 0.0123 }),
    });
    await call(harness, "pentimento_transparent", {
      prompt: "x",
      outputDir: uniqueOut("cost-usd"),
    });
    assert.equal(harness.budget.spent(), 0.0123);
  }

  {
    const usage = { input: 100, output: 200, thoughts: 50, total: 350 };
    const harness = makeHarness({
      runner: async () => ({ images: [RESULT], usage }),
    });
    await call(harness, "pentimento_transparent", {
      prompt: "x",
      outputDir: uniqueOut("cost-usage"),
    });
    assert.ok(
      Math.abs(harness.budget.spent() - estimateCostUsd(usage)) < 1e-12,
      "usage cost must be recorded",
    );
  }

  {
    const harness = makeHarness();
    await call(harness, "pentimento_split", {
      path: inputPath,
      prompt: "split it",
      parts: 4,
      size: "2K",
      outputDir: uniqueOut("cost-estimate"),
    });
    const expected = estimateOpCostUsd({
      op: "layers",
      size: "2K",
      inputImages: 1,
      outputImages: 4,
    });
    assert.ok(
      Math.abs(harness.budget.spent() - expected) < 1e-12,
      "estimate must be the fallback cost",
    );
  }

  // --- files never overwrite ------------------------------------------------

  {
    const dir = uniqueOut("no-overwrite");
    const harness = makeHarness();
    await call(harness, "pentimento_transparent", { prompt: "x", outputDir: dir });
    await call(harness, "pentimento_transparent", { prompt: "x", outputDir: dir });
    assert.deepEqual((await fs.readdir(dir)).sort(), [
      "image-transparent-1.png",
      "image-transparent-2.png",
    ]);
  }

  // --- errors ---------------------------------------------------------------

  {
    const harness = makeHarness({
      runner: async () => {
        throw new Error("provider exploded");
      },
    });
    const result = await call(harness, "pentimento_transparent", {
      prompt: "x",
      outputDir: uniqueOut("throw-out"),
    });
    assert.equal(result.isError, true);
    assert.equal(textOf(result), "provider exploded");
    assert.equal(harness.budget.spent(), 0);
  }

  // --- progress -------------------------------------------------------------

  {
    const notifications = [];
    const harness = makeHarness({
      progressIntervalMs: 20,
      runner: async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
        return DEFAULT_RESULT;
      },
    });
    const result = await call(
      harness,
      "pentimento_transparent",
      { prompt: "x", outputDir: uniqueOut("progress-out") },
      fakeExtra({
        _meta: { progressToken: "tok-1" },
        sendNotification: async (notification) => {
          notifications.push(notification);
        },
      }),
    );
    assert.equal(result.isError, undefined, textOf(result));
    assert.ok(
      notifications.length >= 2,
      `expected progress notifications, got ${notifications.length}`,
    );
    let previous = Number.NEGATIVE_INFINITY;
    for (const notification of notifications) {
      assert.equal(notification.method, "notifications/progress");
      assert.equal(notification.params.progressToken, "tok-1");
      assert.equal(typeof notification.params.progress, "number");
      assert.ok(
        notification.params.progress > previous,
        "progress must strictly increase",
      );
      previous = notification.params.progress;
      assert.match(
        notification.params.message,
        /Waiting for the model… \d+s/,
      );
    }
  }

  {
    const notifications = [];
    const harness = makeHarness({
      progressIntervalMs: 20,
      runner: async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
        return DEFAULT_RESULT;
      },
    });
    await call(
      harness,
      "pentimento_transparent",
      { prompt: "x", outputDir: uniqueOut("progress-none") },
      fakeExtra({
        _meta: {},
        sendNotification: async (notification) => {
          notifications.push(notification);
        },
      }),
    );
    assert.equal(notifications.length, 0, "no token means no notifications");
  }

  {
    const notifications = [];
    const harness = makeHarness({
      progressIntervalMs: 20,
      runner: async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
        return DEFAULT_RESULT;
      },
    });
    await call(
      harness,
      "pentimento_transparent",
      { prompt: "x", outputDir: uniqueOut("progress-no-meta") },
      fakeExtra({
        _meta: undefined,
        sendNotification: async (notification) => {
          notifications.push(notification);
        },
      }),
    );
    assert.equal(notifications.length, 0, "no meta means no notifications");
  }

  // --- cancellation ---------------------------------------------------------

  {
    const harness = makeHarness({
      runner: async () => {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return DEFAULT_RESULT;
      },
    });
    const controller = new AbortController();
    const pending = call(
      harness,
      "pentimento_transparent",
      { prompt: "x", outputDir: uniqueOut("cancel-out") },
      fakeExtra({ signal: controller.signal }),
    );
    setTimeout(() => controller.abort(), 30);
    const result = await pending;
    assert.equal(result.isError, true);
    assert.equal(
      textOf(result),
      "Cancelled. The provider call may still be billed; the estimate was counted.",
    );
    const estimate = estimateOpCostUsd({
      op: "transparent",
      size: "2K",
      inputImages: 0,
      outputImages: 1,
    });
    assert.ok(
      Math.abs(harness.budget.spent() - estimate) < 1e-12,
      "cancelling must record the estimate",
    );
    assert.equal(harness.calls.length, 1);
  }

  // --- parallel calls cannot overshoot the cap ------------------------------

  {
    const one = estimateOpCostUsd({
      op: "transparent",
      size: "2K",
      inputImages: 0,
      outputImages: 1,
    });
    // Room for exactly one call; three start together.
    const harness = makeHarness({
      cap: one * 1.5,
      runner: async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return { images: [RESULT], usage: null, costUsd: one };
      },
    });
    const results = await Promise.all(
      [1, 2, 3].map((n) =>
        call(harness, "pentimento_transparent", {
          prompt: `x${n}`,
          outputDir: uniqueOut(`parallel-${n}`),
        }),
      ),
    );
    assert.equal(results.filter((r) => !r.isError).length, 1, "only one parallel call may run");
    assert.equal(harness.calls.length, 1, "refused parallel calls must not reach the runner");
    assert.ok(harness.budget.spent() <= one * 1.5);
  }

  // A failing runner releases its reservation without spending.
  {
    const one = estimateOpCostUsd({
      op: "transparent",
      size: "2K",
      inputImages: 0,
      outputImages: 1,
    });
    const harness = makeHarness({
      cap: one * 1.5,
      runner: async () => {
        throw new Error("boom");
      },
    });
    const first = await call(harness, "pentimento_transparent", {
      prompt: "x",
      outputDir: uniqueOut("release-1"),
    });
    assert.equal(first.isError, true);
    assert.equal(harness.budget.spent(), 0);
    assert.ok(harness.budget.remaining() > one, "reservation must be released after a failure");
  }

  // --- stdout is the protocol ----------------------------------------------

  {
    const srcDir = fileURLToPath(new URL("../src", import.meta.url));
    for (const file of await fs.readdir(srcDir)) {
      if (!file.endsWith(".ts")) continue;
      const source = await fs.readFile(path.join(srcDir, file), "utf8");
      assert.ok(
        !source.includes("console.log"),
        `${file} must not contain console.log`,
      );
    }
  }
} finally {
  await fs.rm(tmp, { recursive: true, force: true });
}

console.log("tools checks passed");
