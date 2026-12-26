import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { nearestAspectRatio } from "../dist/lib/aspect.js";
import { estimateCostUsd, formatUsd } from "../dist/lib/cost.js";
import { createBudget, estimateOpCostUsd, formatBudget } from "../dist/mcp/src/budget.js";
import { Nb3Error, buildBody } from "../dist/lib/nb3.js";
import { createPathGuard } from "../dist/mcp/src/paths.js";
import { createTools, costForTool } from "../dist/mcp/src/tools.js";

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
const SVG_TEXT =
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';
const SVG_RESULT = {
  mime: "image/svg+xml",
  data: Buffer.from(SVG_TEXT).toString("base64"),
};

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

  // Real images for resizeToInput: the fixtures above are header-only fakes
  // that sharp cannot decode. Build them before any tool call loads image-ops.
  const realSquarePng = await sharp({
    create: {
      width: 1024,
      height: 1024,
      channels: 3,
      background: { r: 120, g: 160, b: 200 },
    },
  })
    .png()
    .toBuffer();
  const realCloseRatioPng = await sharp({
    create: {
      width: 1000,
      height: 745,
      channels: 3,
      background: { r: 200, g: 120, b: 60 },
    },
  })
    .png()
    .toBuffer();
  const realJpeg = await sharp({
    create: {
      width: 800,
      height: 600,
      channels: 3,
      background: { r: 60, g: 180, b: 120 },
    },
  })
    .jpeg()
    .toBuffer();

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
      objects: ["chair, the brown one", "dog"],
      size: "2K",
      outputDir: uniqueOut("cutout-out"),
    });
    assert.equal(result.isError, undefined, textOf(result));
    const request = harness.calls[0];
    assert.equal(request.op, "cutout");
    // A comma belongs to the name; it must not turn one object into two.
    assert.deepEqual(request.objects, ["chair, the brown one", "dog"]);
    assert.match(buildBody(request).input[1].text, /Extract 2 .*\(1\) the chair, the brown one and \(2\) the dog\./);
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

  {
    const harness = makeHarness({
      result: { images: [SVG_RESULT], usage: null },
    });
    const result = await call(harness, "pentimento_svg", {
      prompt: " a red logo ",
      size: "4K",
      aspectRatio: "16:9",
      outputDir: uniqueOut("svg-out"),
    });
    assert.equal(result.isError, undefined, textOf(result));
    assert.deepEqual(harness.calls[0], {
      op: "svg",
      prompt: "a red logo",
      imageSize: "4K",
      thinking: "medium",
      aspectRatio: "16:9",
    });
  }

  {
    const harness = makeHarness({
      result: { images: [SVG_RESULT], usage: null },
    });
    await call(harness, "pentimento_svg", {
      prompt: "x",
      outputDir: uniqueOut("svg-defaults"),
    });
    assert.deepEqual(harness.calls[0], {
      op: "svg",
      prompt: "x",
      imageSize: "2K",
      thinking: "medium",
    });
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

  // --- SVG output handling --------------------------------------------------

  {
    const harness = makeHarness({
      result: { images: [SVG_RESULT, RESULT], usage: null },
    });
    const dir = uniqueOut("svg-plus-png");
    const result = await call(harness, "pentimento_svg", {
      prompt: "x",
      outputDir: dir,
    });
    assert.equal(result.isError, undefined, textOf(result));
    assert.deepEqual((await fs.readdir(dir)).sort(), [
      "image-svg-1.svg",
      "image-svg-2.png",
    ]);
    assert.equal(
      await fs.readFile(path.join(dir, "image-svg-1.svg"), "utf8"),
      SVG_TEXT,
    );
    const text = textOf(result);
    const svgLine = text
      .split("\n")
      .find((line) => line.includes("image-svg-1.svg"));
    const pngLine = text
      .split("\n")
      .find((line) => line.includes("image-svg-2.png"));
    assert.ok(svgLine, "svg line present");
    assert.ok(pngLine, "png line present");
    assert.ok(!/\d+x\d+/.test(svgLine), "svg line must not show WxH");
    assert.match(svgLine, /KB\)$/);
    assert.match(pngLine, /4x3/);
    assert.match(pngLine, /KB\)$/);
    assert.ok(!text.includes("Warning: no SVG file was returned"));
  }

  {
    const harness = makeHarness({
      result: {
        images: [
          {
            mime: "image/svg+xml",
            data: Buffer.from("<html>not svg</html>").toString("base64"),
          },
        ],
        usage: null,
      },
    });
    const dir = uniqueOut("svg-invalid");
    const result = await call(harness, "pentimento_svg", {
      prompt: "x",
      outputDir: dir,
    });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /^Skipped image 1 of 1: The model returned an SVG file that is not valid SVG\ncost ≈ /);
    assert.deepEqual(await fs.readdir(dir), []);
  }

  for (const bad of [
    '<svg onload="alert(1)"></svg>',
    '<svg><rect onClick = "x()"/></svg>',
    '<svg><a href="JavaScript:alert(1)"><rect/></a></svg>',
  ]) {
    const harness = makeHarness({
      result: {
        images: [{ mime: "image/svg+xml", data: Buffer.from(bad).toString("base64") }],
        usage: null,
      },
    });
    const dir = uniqueOut("svg-active");
    const result = await call(harness, "pentimento_svg", { prompt: "x", size: "2K", outputDir: dir });
    assert.equal(result.isError, true, bad);
    assert.match(textOf(result), /active content/);
    assert.deepEqual(await fs.readdir(dir), [], "nothing may be written for " + bad);
  }

  // Harmless SVG text that merely contains "on" words must still pass.
  {
    const ok = '<svg><text>one million, location = home</text></svg>';
    const harness = makeHarness({
      result: { images: [{ mime: "image/svg+xml", data: Buffer.from(ok).toString("base64") }], usage: null },
    });
    const result = await call(harness, "pentimento_svg", { prompt: "x", size: "2K", outputDir: uniqueOut("svg-ok-words") });
    assert.equal(result.isError, undefined, textOf(result));
  }

  {
    const scriptSvg = '<svg><ScRiPt>alert(1)</ScRiPt></svg>';
    const harness = makeHarness({
      result: {
        images: [
          RESULT,
          {
            mime: "image/svg+xml",
            data: Buffer.from(scriptSvg).toString("base64"),
          },
        ],
        usage: null,
      },
    });
    const dir = uniqueOut("svg-script");
    const result = await call(harness, "pentimento_svg", {
      prompt: "x",
      size: "2K",
      outputDir: dir,
    });
    // The bad SVG is never written; the paid raster next to it is kept.
    assert.equal(result.isError, undefined);
    assert.match(textOf(result), /Skipped image 2 of 2: The SVG contained active content/);
    assert.deepEqual(await fs.readdir(dir), ["image-svg-1.png"]);
  }

  {
    const harness = makeHarness();
    const dir = uniqueOut("svg-raster-only");
    const result = await call(harness, "pentimento_svg", {
      prompt: "x",
      outputDir: dir,
    });
    assert.equal(result.isError, undefined, textOf(result));
    assert.match(
      textOf(result),
      /Warning: no SVG file was returned, only a raster preview\./,
    );
    assert.deepEqual(await fs.readdir(dir), ["image-svg-1.png"]);
    assert.match(textOf(result), /4x3/);
  }

  // --- pentimento_edit resizeToInput ---------------------------------------

  {
    // Input 1000x750, returned 1024x1024: stretched by 33.3%.
    const resultFor = {
      images: [{ mime: "image/png", data: realSquarePng.toString("base64") }],
      usage: null,
    };
    const onDir = uniqueOut("edit-resize-on");
    const on = makeHarness({ result: resultFor });
    const result = await call(on, "pentimento_edit", {
      path: inputPath,
      prompt: "resize it",
      resizeToInput: true,
      outputDir: onDir,
    });
    assert.equal(result.isError, undefined, textOf(result));
    const text = textOf(result);
    assert.match(text, /Resized to 1000x750 \(stretched by 33\.3%\)\./);
    assert.ok(!text.includes("not resized"), text);
    assert.match(text, /Returned size: 1024x1024\./);
    const files = await fs.readdir(onDir);
    assert.deepEqual(files, ["photo-edit-1.png"]);
    const written = await fs.readFile(path.join(onDir, files[0]));
    const meta = await sharp(written).metadata();
    assert.equal(meta.format, "png");
    assert.equal(meta.width, 1000);
    assert.equal(meta.height, 750);

    const off = makeHarness({ result: resultFor });
    const offResult = await call(off, "pentimento_edit", {
      path: inputPath,
      prompt: "resize it",
      size: "2K",
      outputDir: uniqueOut("edit-resize-off-budget"),
    });
    assert.equal(offResult.isError, undefined, textOf(offResult));
    assert.equal(
      on.budget.spent(),
      off.budget.spent(),
      "resizeToInput is local and free; the cost must not change",
    );
  }

  {
    // Returned ratio within 2% of the input: no stretch parenthetical.
    const harness = makeHarness({
      result: {
        images: [
          { mime: "image/png", data: realCloseRatioPng.toString("base64") },
        ],
        usage: null,
      },
    });
    const dir = uniqueOut("edit-resize-close");
    const result = await call(harness, "pentimento_edit", {
      path: inputPath,
      prompt: "x",
      resizeToInput: true,
      outputDir: dir,
    });
    assert.equal(result.isError, undefined, textOf(result));
    const text = textOf(result);
    assert.match(text, /^Resized to 1000x750\.$/m);
    assert.ok(!text.includes("stretched by"), text);
    assert.ok(!text.includes("not resized"), text);
  }

  {
    // Default (option omitted): returned bytes written unchanged, reply as before.
    const harness = makeHarness();
    const dir = uniqueOut("edit-resize-default");
    const result = await call(harness, "pentimento_edit", {
      path: inputPath,
      prompt: "x",
      outputDir: dir,
    });
    assert.equal(result.isError, undefined, textOf(result));
    const files = await fs.readdir(dir);
    assert.deepEqual(files, ["photo-edit-1.png"]);
    const filePath = await fs.realpath(path.join(dir, files[0]));
    const written = await fs.readFile(filePath);
    const returned = png(4, 3);
    assert.ok(
      written.equals(returned),
      "the default must write the returned bytes byte-identically",
    );
    const expectedCost = estimateOpCostUsd(
      costForTool({ tool: "pentimento_edit", size: "2K", references: 0 }),
    );
    const kb = (returned.length / 1024).toFixed(1);
    assert.deepEqual(textOf(result).split("\n"), [
      "Wrote 1 file(s):",
      `${filePath} (4x3, ${kb} KB)`,
      "Returned size: 4x3.",
      `cost ≈ ${formatUsd(expectedCost)} (${formatBudget(harness.budget)})`,
    ]);
  }

  {
    // Undecodable returned bytes: keep the result, add notes, keep the cost.
    const harness = makeHarness();
    const dir = uniqueOut("edit-resize-undecodable");
    const result = await call(harness, "pentimento_edit", {
      path: inputPath,
      prompt: "x",
      resizeToInput: true,
      outputDir: dir,
    });
    assert.equal(result.isError, undefined, textOf(result));
    const text = textOf(result);
    assert.match(text, /could not be resized/);
    assert.match(text, /the result is not resized/);
    const files = await fs.readdir(dir);
    assert.deepEqual(files, ["photo-edit-1.png"]);
    const written = await fs.readFile(path.join(dir, files[0]));
    assert.ok(
      written.equals(png(4, 3)),
      "the original returned bytes must still be written",
    );
    const expectedCost = estimateOpCostUsd(
      costForTool({ tool: "pentimento_edit", size: "2K", references: 0 }),
    );
    assert.ok(
      Math.abs(harness.budget.spent() - expectedCost) < 1e-12,
      "the cost must be recorded as normal",
    );
  }

  {
    // A returned JPEG is written as a PNG file when resized.
    const harness = makeHarness({
      result: {
        images: [{ mime: "image/jpeg", data: realJpeg.toString("base64") }],
        usage: null,
      },
    });
    const dir = uniqueOut("edit-resize-jpeg");
    const result = await call(harness, "pentimento_edit", {
      path: inputPath,
      prompt: "x",
      resizeToInput: true,
      outputDir: dir,
    });
    assert.equal(result.isError, undefined, textOf(result));
    assert.match(textOf(result), /Resized to 1000x750\./);
    const files = await fs.readdir(dir);
    assert.deepEqual(files, ["photo-edit-1.png"]);
    const written = await fs.readFile(path.join(dir, files[0]));
    assert.equal(
      written.subarray(0, 8).toString("hex"),
      "89504e470d0a1a0a",
    );
    const meta = await sharp(written).metadata();
    assert.equal(meta.format, "png");
    assert.equal(meta.width, 1000);
    assert.equal(meta.height, 750);
  }

  {
    // An oversized input header is refused before any paid call or reservation.
    const oversizedSidePath = path.join(root, "oversized-side.png");
    await fs.writeFile(oversizedSidePath, png(12001, 10));
    const oversizedPixelsPath = path.join(root, "oversized-pixels.png");
    await fs.writeFile(oversizedPixelsPath, png(7000, 7000));

    const sideHarness = makeHarness();
    const sideResult = await call(sideHarness, "pentimento_edit", {
      path: oversizedSidePath,
      prompt: "x",
      resizeToInput: true,
      outputDir: uniqueOut("edit-resize-too-big-side"),
    });
    assert.equal(sideResult.isError, true);
    assert.equal(
      textOf(sideResult),
      "resizeToInput needs an input up to 12000 px per side and 40 MP; this one is 12001x10. Turn resizeToInput off or shrink the input first.",
    );
    assert.equal(sideHarness.calls.length, 0, "an oversized input must not reach the runner");
    assert.equal(sideHarness.budget.spent(), 0);
    await assert.rejects(fs.stat(uniqueOut("edit-resize-too-big-side")));

    const pixelsHarness = makeHarness();
    const pixelsResult = await call(pixelsHarness, "pentimento_edit", {
      path: oversizedPixelsPath,
      prompt: "x",
      resizeToInput: true,
      outputDir: uniqueOut("edit-resize-too-many-pixels"),
    });
    assert.equal(pixelsResult.isError, true);
    assert.equal(
      textOf(pixelsResult),
      "resizeToInput needs an input up to 12000 px per side and 40 MP; this one is 7000x7000. Turn resizeToInput off or shrink the input first.",
    );
    assert.equal(pixelsHarness.calls.length, 0);
    assert.equal(pixelsHarness.budget.spent(), 0);

    // With resizeToInput off the same oversized input still works.
    const offHarness = makeHarness();
    const offResult = await call(offHarness, "pentimento_edit", {
      path: oversizedSidePath,
      prompt: "x",
      outputDir: uniqueOut("edit-resize-off-oversized"),
    });
    assert.equal(offResult.isError, undefined, textOf(offResult));
    assert.equal(offHarness.calls.length, 1);
  }

  {
    // The tool schema exposes resizeToInput with default false.
    const harness = makeHarness();
    const editTool = tool(harness, "pentimento_edit");
    const parsed = editTool.inputSchema.parse({ path: inputPath, prompt: "x" });
    assert.equal(parsed.resizeToInput, false);
    const parsedTrue = editTool.inputSchema.parse({
      path: inputPath,
      prompt: "x",
      resizeToInput: true,
    });
    assert.equal(parsedTrue.resizeToInput, true);
    assert.equal(
      editTool.inputSchema.safeParse({
        path: inputPath,
        prompt: "x",
        resizeToInput: "yes",
      }).success,
      false,
    );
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
    const harness = makeHarness({
      result: { images: [SVG_RESULT], usage: null },
    });
    const result = await call(harness, "pentimento_svg", { prompt: "" });
    assert.equal(result.isError, true);
    assert.equal(harness.calls.length, 0);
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

  // --- pentimento_estimate ties the fallback cost to the estimate -----------

  {
    const estimateCases = [
      {
        tool: "pentimento_split",
        estimate: { tool: "pentimento_split", size: "1K", parts: 3 },
        call: {
          path: inputPath,
          parts: 3,
          prompt: "split it",
          size: "1K",
          outputDir: uniqueOut("estimate-split-out"),
        },
      },
      {
        tool: "pentimento_transparent",
        estimate: { tool: "pentimento_transparent", size: "4K" },
        call: {
          prompt: "x",
          size: "4K",
          outputDir: uniqueOut("estimate-transparent-out"),
        },
      },
      {
        tool: "pentimento_edit",
        estimate: { tool: "pentimento_edit", size: "2K", references: 2 },
        call: {
          path: editPath,
          prompt: "x",
          references: [jpgPath, inputPath],
          size: "2K",
          outputDir: uniqueOut("estimate-edit-out"),
        },
      },
      {
        tool: "pentimento_mask_edit",
        estimate: { tool: "pentimento_mask_edit", size: "2K" },
        call: {
          path: inputPath,
          maskPath,
          prompt: "x",
          size: "2K",
          outputDir: uniqueOut("estimate-mask-out"),
        },
      },
      {
        tool: "pentimento_cutout",
        estimate: { tool: "pentimento_cutout", size: "2K", objects: 3 },
        call: {
          path: inputPath,
          objects: ["cat", "dog", "bird"],
          size: "2K",
          outputDir: uniqueOut("estimate-cutout-out"),
        },
      },
      {
        tool: "pentimento_map",
        estimate: { tool: "pentimento_map", size: "1K", kind: "normals" },
        call: {
          path: inputPath,
          kind: "normals",
          size: "1K",
          outputDir: uniqueOut("estimate-map-out"),
        },
      },
      {
        tool: "pentimento_upscale",
        estimate: { tool: "pentimento_upscale", size: "4K", images: 2 },
        call: {
          paths: [inputPath, jpgPath],
          size: "4K",
          outputDir: uniqueOut("estimate-upscale-out"),
        },
      },
      {
        tool: "pentimento_svg",
        estimate: { tool: "pentimento_svg", size: "2K" },
        call: {
          prompt: "x",
          size: "2K",
          outputDir: uniqueOut("estimate-svg-out"),
        },
      },
    ];

    for (const testCase of estimateCases) {
      const harness = makeHarness();
      const estimateResult = await call(
        harness,
        "pentimento_estimate",
        testCase.estimate,
      );
      assert.equal(estimateResult.isError, undefined, textOf(estimateResult));
      const expected = estimateOpCostUsd(costForTool(testCase.estimate));
      assert.deepEqual(textOf(estimateResult).split("\n"), [
        `Estimated cost ≈ ${formatUsd(expected)} for ${testCase.estimate.tool} at ${testCase.estimate.size}.`,
        "Session ≈ $0.00 of $1.00; $1.00 left.",
        "Rough upper bound, not a price list.",
      ]);
      assert.equal(harness.calls.length, 0, "the estimate must not call the runner");
      assert.equal(harness.budget.spent(), 0);

      const result = await call(harness, testCase.tool, testCase.call);
      assert.equal(result.isError, undefined, textOf(result));
      assert.equal(harness.calls.length, 1);
      assert.equal(
        harness.budget.spent(),
        expected,
        `${testCase.tool} fallback cost must equal the estimate`,
      );
    }

    // Defaults match the tool defaults: parts 4, references 0, objects 2,
    // images 1, kind depth, size 2K.
    const defaultCases = [
      {
        tool: "pentimento_split",
        estimate: { tool: "pentimento_split" },
        cost: { tool: "pentimento_split", size: "2K", parts: 4 },
        call: {
          path: inputPath,
          prompt: "x",
          outputDir: uniqueOut("estimate-default-split"),
        },
      },
      {
        tool: "pentimento_edit",
        estimate: { tool: "pentimento_edit" },
        cost: { tool: "pentimento_edit", size: "2K", references: 0 },
        call: {
          path: inputPath,
          prompt: "x",
          outputDir: uniqueOut("estimate-default-edit"),
        },
      },
      {
        tool: "pentimento_cutout",
        estimate: { tool: "pentimento_cutout" },
        cost: { tool: "pentimento_cutout", size: "2K", objects: 2 },
        call: {
          path: inputPath,
          objects: ["a", "b"],
          outputDir: uniqueOut("estimate-default-cutout"),
        },
      },
      {
        tool: "pentimento_map",
        estimate: { tool: "pentimento_map" },
        cost: { tool: "pentimento_map", size: "2K", kind: "depth" },
        call: {
          path: inputPath,
          kind: "depth",
          outputDir: uniqueOut("estimate-default-map"),
        },
      },
      {
        tool: "pentimento_upscale",
        estimate: { tool: "pentimento_upscale" },
        cost: { tool: "pentimento_upscale", size: "2K", images: 1 },
        call: {
          paths: [inputPath],
          outputDir: uniqueOut("estimate-default-upscale"),
        },
      },
      {
        tool: "pentimento_svg",
        estimate: { tool: "pentimento_svg" },
        cost: { tool: "pentimento_svg", size: "2K" },
        call: {
          prompt: "x",
          outputDir: uniqueOut("estimate-default-svg"),
        },
      },
    ];
    for (const testCase of defaultCases) {
      const harness = makeHarness();
      const estimateResult = await call(
        harness,
        "pentimento_estimate",
        testCase.estimate,
      );
      assert.equal(estimateResult.isError, undefined, textOf(estimateResult));
      const expected = estimateOpCostUsd(costForTool(testCase.cost));
      assert.match(
        textOf(estimateResult),
        new RegExp(
          `^Estimated cost ≈ \\${formatUsd(expected)} for ${testCase.tool} at 2K\\.`,
        ),
      );
      const result = await call(harness, testCase.tool, testCase.call);
      assert.equal(result.isError, undefined, textOf(result));
      assert.equal(
        harness.budget.spent(),
        expected,
        `${testCase.tool} defaults must match the estimate`,
      );
    }
  }

  // The estimate reads the budget but never reserves, records or writes files.
  {
    const noOut = uniqueOut("estimate-no-output");
    const harness = makeHarness({ cap: 2, defaultOutDir: noOut });
    harness.budget.record(0.5);
    const result = await call(harness, "pentimento_estimate", {
      tool: "pentimento_transparent",
      size: "2K",
    });
    assert.equal(result.isError, undefined, textOf(result));
    assert.equal(harness.calls.length, 0, "the estimate must not call the runner");
    assert.equal(harness.budget.spent(), 0.5);
    assert.equal(harness.budget.remaining(), 1.5);
    assert.deepEqual(textOf(result).split("\n"), [
      `Estimated cost ≈ ${formatUsd(
        estimateOpCostUsd(
          costForTool({ tool: "pentimento_transparent", size: "2K" }),
        ),
      )} for pentimento_transparent at 2K.`,
      "Session ≈ $0.50 of $2.00; $1.50 left.",
      "Rough upper bound, not a price list.",
    ]);
    await assert.rejects(fs.stat(noOut), "the estimate must not create output");
  }

  {
    // Even when the cap could not cover the call, the estimate still answers.
    const harness = makeHarness({ cap: 0.0001 });
    const result = await call(harness, "pentimento_estimate", {
      tool: "pentimento_split",
      size: "4K",
    });
    assert.equal(result.isError, undefined, textOf(result));
    assert.equal(harness.calls.length, 0);
    assert.equal(harness.budget.spent(), 0);
    assert.equal(harness.budget.remaining(), 0.0001);
  }

  {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_estimate", {
      tool: "pentimento_upscale",
      size: "1K",
    });
    assert.equal(result.isError, true);
    assert.match(
      textOf(result),
      /upscale supports 2K or 4K only, got 1K/,
    );
    assert.equal(harness.calls.length, 0);
    assert.equal(harness.budget.spent(), 0);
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
    // An unknown failure may have been billed, so the estimate counts.
    assert.match(textOf(result), /^provider exploded\nThe provider may have billed this call/);
    const one = estimateOpCostUsd({ op: "transparent", size: "2K", inputImages: 0, outputImages: 1 });
    assert.ok(Math.abs(harness.budget.spent() - one) < 1e-12);
  }

  // Failed calls that may be billed cannot run past the cap.
  {
    const harness = makeHarness({
      cap: 0.2,
      runner: async () => {
        throw new Nb3Error("timed out", 504, true);
      },
    });
    for (let index = 0; index < 20; index += 1) {
      await call(harness, "pentimento_transparent", { prompt: "x", outputDir: uniqueOut("billed-fail") });
    }
    assert.equal(harness.calls.length, 2);
    assert.ok(harness.budget.spent() <= 0.2);
  }

  // One unusable image is skipped, the rest keep the right input's name.
  {
    const bad = { mime: "image/webp", data: "UklGRg==" };
    const harness = makeHarness({
      result: { images: [RESULT, bad, RESULT], usage: null, costUsd: 0.06, warning: "1 image missing" },
    });
    const dir = uniqueOut("partial");
    const result = await call(harness, "pentimento_upscale", {
      paths: [inputPath, editPath, sevenPaths[0]],
      outputDir: dir,
    });
    assert.equal(result.isError, undefined, textOf(result));
    assert.deepEqual((await fs.readdir(dir)).sort(), ["extra-0-upscale-1.png", "photo-upscale-1.png"]);
    assert.match(textOf(result), /Skipped image 2 of 3: /);
    assert.match(textOf(result), /Warning: 1 image missing\ncost ≈ \$0\.060/);
  }

  // A failed write names the cost and the files that were already written.
  {
    const guard = createPathGuard({ allowedDirs: [root] });
    let writes = 0;
    const harness = makeHarness({
      result: { images: [RESULT, RESULT], usage: null, costUsd: 0.04 },
      guard: {
        ...guard,
        writeOutputFile: async (...args) => {
          writes += 1;
          if (writes === 2) throw new Error("disk full");
          return guard.writeOutputFile(...args);
        },
      },
    });
    const result = await call(harness, "pentimento_transparent", { prompt: "x", outputDir: uniqueOut("disk-full") });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /image 2 of 2: disk full\nAlready written: .*image-transparent-1\.png\ncost ≈ /);
  }

  // Split works without a prompt, as its schema says.
  for (const prompt of [undefined, "  "]) {
    const harness = makeHarness();
    const result = await call(harness, "pentimento_split", { path: inputPath, prompt, outputDir: uniqueOut("split-no-prompt") });
    assert.equal(result.isError, undefined, textOf(result));
    assert.ok(harness.calls[0].prompt.length > 0);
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

  // A call refused before any generation releases its reservation unspent.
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
        throw new Nb3Error("boom", 400);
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
