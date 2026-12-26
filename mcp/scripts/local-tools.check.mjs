import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createBudget } from "../dist/mcp/src/budget.js";
import {
  assertTotalInputBytes,
  createLocalTools,
  MAX_TOTAL_INPUT_BYTES,
} from "../dist/mcp/src/local-tools.js";
import { createPathGuard } from "../dist/mcp/src/paths.js";
import { createPentimentoServer } from "../dist/mcp/src/server.js";

async function createPng(width, height, channels, background) {
  return sharp({ create: { width, height, channels, background } })
    .png()
    .toBuffer();
}

async function sharpSize(filePath) {
  // image-ops blocks sharp's file loaders (only Buffer decoders remain), so
  // read the bytes and decode from a Buffer here too.
  const metadata = await sharp(await fs.readFile(filePath)).metadata();
  return { width: metadata.width, height: metadata.height };
}

function textOf(result) {
  return result.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

function linesOf(result) {
  return textOf(result).split("\n");
}

function filePathFromReply(result) {
  const lines = linesOf(result);
  const match = /^(.*) \((\d+)x(\d+), \d+\.\d KB\)$/.exec(lines[1]);
  assert.ok(match, `unexpected file line: ${lines[1]}`);
  return { filePath: match[1], width: Number(match[2]), height: Number(match[3]) };
}

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "pentimento-local-tools-"));
const root = path.join(tmp, "root");
const outside = path.join(tmp, "outside");

try {
  await fs.mkdir(root);
  await fs.mkdir(outside);

  // Combined input-byte budget helper (120 MB across a multi-input call).
  assert.equal(MAX_TOTAL_INPUT_BYTES, 120 * 1024 * 1024);
  const oneMb = 1024 * 1024;
  assert.equal(assertTotalInputBytes(0, oneMb), oneMb);
  assert.equal(
    assertTotalInputBytes(MAX_TOTAL_INPUT_BYTES - 1, 1),
    MAX_TOTAL_INPUT_BYTES,
  );
  assert.equal(
    assertTotalInputBytes(MAX_TOTAL_INPUT_BYTES, 0),
    MAX_TOTAL_INPUT_BYTES,
  );
  let runningBytes = 0;
  for (let index = 0; index < 6; index += 1) {
    runningBytes = assertTotalInputBytes(runningBytes, 19 * oneMb);
  }
  assert.equal(runningBytes, 114 * oneMb);
  assert.throws(
    () => assertTotalInputBytes(runningBytes, 7 * oneMb),
    (error) =>
      error instanceof Error &&
      /^Inputs are too large together \(121\.0 MB, maximum 120 MB\)$/.test(
        error.message,
      ),
  );
  assert.throws(
    () => assertTotalInputBytes(MAX_TOTAL_INPUT_BYTES, 1),
    (error) =>
      error instanceof Error &&
      /^Inputs are too large together \(.+ MB, maximum 120 MB\)$/.test(
        error.message,
      ),
  );

  const opaquePath = path.join(root, "opaque.png");
  await fs.writeFile(
    opaquePath,
    await createPng(200, 100, 3, { r: 200, g: 100, b: 50 }),
  );

  const transparentPath = path.join(root, "transparent.png");
  await fs.writeFile(
    transparentPath,
    await createPng(120, 90, 4, { r: 0, g: 0, b: 0, alpha: 0 }),
  );

  const outsidePath = path.join(outside, "outside.png");
  await fs.writeFile(
    outsidePath,
    await createPng(10, 10, 3, { r: 1, g: 2, b: 3 }),
  );

  const trimPath = path.join(root, "trim.png");
  const opaqueRect = await sharp({
    create: {
      width: 40,
      height: 30,
      channels: 4,
      background: { r: 255, g: 0, b: 0, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  const trimBytes = await sharp({
    create: {
      width: 100,
      height: 100,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: opaqueRect, left: 20, top: 30 }])
    .png()
    .toBuffer();
  await fs.writeFile(trimPath, trimBytes);

  const basePath = path.join(root, "base.png");
  await fs.writeFile(
    basePath,
    await createPng(100, 80, 3, { r: 20, g: 40, b: 60 }),
  );
  const hiddenPath = path.join(root, "hidden.png");
  await fs.writeFile(
    hiddenPath,
    await createPng(100, 80, 3, { r: 0, g: 255, b: 0 }),
  );
  const overlayPath = path.join(root, "overlay.png");
  await fs.writeFile(
    overlayPath,
    await createPng(100, 80, 4, { r: 255, g: 0, b: 0, alpha: 128 }),
  );
  const topPath = path.join(root, "top.png");
  await fs.writeFile(
    topPath,
    await createPng(100, 80, 4, { r: 0, g: 0, b: 255, alpha: 64 }),
  );

  const whitePath = path.join(root, "white.png");
  await fs.writeFile(
    whitePath,
    await createPng(64, 64, 3, { r: 255, g: 255, b: 255 }),
  );
  const whiteLayerPath = path.join(root, "white-layer.png");
  await fs.writeFile(
    whiteLayerPath,
    await createPng(64, 64, 3, { r: 255, g: 255, b: 255 }),
  );
  const blackLayerPath = path.join(root, "black-layer.png");
  await fs.writeFile(
    blackLayerPath,
    await createPng(64, 64, 3, { r: 0, g: 0, b: 0 }),
  );
  const sourceWidePath = path.join(root, "wide.png");
  await fs.writeFile(
    sourceWidePath,
    await createPng(64, 48, 3, { r: 255, g: 255, b: 255 }),
  );

  const fakePngPath = path.join(root, "not-an-image.png");
  await fs.writeFile(fakePngPath, Buffer.from("this is not an image"));
  const svgPngPath = path.join(root, "vector.png");
  await fs.writeFile(
    svgPngPath,
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
        '<rect width="10" height="10" fill="red"/></svg>',
    ),
  );

  const runnerCalls = [];
  const runner = async (req) => {
    runnerCalls.push(req);
    throw new Error("local tools must never call the runner");
  };
  const budget = createBudget(1);
  const guard = createPathGuard({ allowedDirs: [root] });
  const defaultOutDir = path.join(root, "default-out");
  const localTools = createLocalTools({ guard, defaultOutDir });
  const server = createPentimentoServer({
    runner,
    budget,
    guard,
    defaultOutDir,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "pentimento-local-tools-check", version: "0.0.0" });
  await client.connect(clientTransport);

  async function call(name, args) {
    return client.callTool({ name, arguments: args });
  }

  try {
    // image_info: opaque and transparent PNGs, alpha flag and cost line.
    {
      const result = await call("pentimento_image_info", {
        paths: [opaquePath, transparentPath],
      });
      assert.notEqual(result.isError, true, textOf(result));
      const lines = linesOf(result);
      assert.equal(lines.length, 3);
      assert.match(
        lines[0],
        new RegExp(`^${opaquePath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: png 200x100, alpha no, (?!0\\.0 )\\d+\\.\\d KB$`),
      );
      assert.match(
        lines[1],
        new RegExp(`^${transparentPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: png 120x90, alpha yes, (?!0\\.0 )\\d+\\.\\d KB$`),
      );
      assert.equal(lines[2], "cost $0 (local, no model call)");
    }

    // image_info: from 1 MB up the size is in MB (noise does not compress).
    {
      const bigPath = path.join(root, "big-noise.png");
      const noise = Buffer.from(Array.from({ length: 800 * 600 * 3 }, () => Math.floor(Math.random() * 256)));
      await fs.writeFile(
        bigPath,
        await sharp(noise, { raw: { width: 800, height: 600, channels: 3 } }).png().toBuffer(),
      );
      const result = await call("pentimento_image_info", { paths: [bigPath] });
      assert.match(linesOf(result)[0], /png 800x600, alpha no, 1\.\d MB$/);
    }

    // resize: reply text, output dimensions, and no overwrite on a second call.
    {
      const outDir = path.join(root, "resize-out");
      const result = await call("pentimento_resize", {
        path: opaquePath,
        width: 50,
        outputDir: outDir,
      });
      assert.notEqual(result.isError, true, textOf(result));
      const lines = linesOf(result);
      assert.equal(lines.length, 4);
      assert.equal(lines[0], "Wrote 1 file(s):");
      const file = filePathFromReply(result);
      assert.equal(file.width, 50);
      assert.equal(file.height, 25);
      assert.ok(
        file.filePath.endsWith("opaque-resize-1.png"),
        `unexpected output path ${file.filePath}`,
      );
      assert.equal(lines[2], "From 200x100 png, fit inside.");
      assert.equal(lines[3], "cost $0 (local, no model call)");
      const written = await sharpSize(file.filePath);
      assert.equal(written.width, 50);
      assert.equal(written.height, 25);

      const second = await call("pentimento_resize", {
        path: opaquePath,
        width: 50,
        outputDir: outDir,
      });
      assert.notEqual(second.isError, true, textOf(second));
      const secondFile = filePathFromReply(second);
      assert.ok(
        secondFile.filePath.endsWith("opaque-resize-2.png"),
        `second call must not overwrite: ${secondFile.filePath}`,
      );
      assert.notEqual(secondFile.filePath, file.filePath);
      assert.equal((await fs.readdir(outDir)).length, 2);
    }

    // crop: reply text, dimensions, and out-of-bounds error.
    {
      const outDir = path.join(root, "crop-out");
      const result = await call("pentimento_crop", {
        path: opaquePath,
        left: 10,
        top: 5,
        width: 80,
        height: 40,
        outputDir: outDir,
      });
      assert.notEqual(result.isError, true, textOf(result));
      const lines = linesOf(result);
      assert.equal(lines.length, 3);
      assert.equal(lines[0], "Wrote 1 file(s):");
      const file = filePathFromReply(result);
      assert.equal(file.width, 80);
      assert.equal(file.height, 40);
      assert.ok(file.filePath.endsWith("opaque-crop-1.png"));
      assert.equal(lines[2], "cost $0 (local, no model call)");
      const written = await sharpSize(file.filePath);
      assert.equal(written.width, 80);
      assert.equal(written.height, 40);

      const bad = await call("pentimento_crop", {
        path: opaquePath,
        left: 150,
        top: 0,
        width: 100,
        height: 10,
        outputDir: outDir,
      });
      assert.equal(bad.isError, true);
      assert.match(textOf(bad), /Crop box .* is outside the 200x100 image/);
    }

    // trim: bounding box, offsets and output PNG dimensions.
    {
      const outDir = path.join(root, "trim-out");
      const result = await call("pentimento_trim", {
        path: trimPath,
        outputDir: outDir,
      });
      assert.notEqual(result.isError, true, textOf(result));
      const lines = linesOf(result);
      assert.equal(lines.length, 4);
      assert.equal(lines[0], "Wrote 1 file(s):");
      const file = filePathFromReply(result);
      assert.equal(file.width, 40);
      assert.equal(file.height, 30);
      assert.ok(file.filePath.endsWith("trim-trim-1.png"));
      assert.equal(
        lines[2],
        "Trimmed 100x100 -> 40x30, offset left 20 top 30",
      );
      assert.equal(lines[3], "cost $0 (local, no model call)");
      const written = await sharpSize(file.filePath);
      assert.equal(written.width, 40);
      assert.equal(written.height, 30);
    }

    // composite: hidden layer line, PNG dimensions, an offset error and outside note.
    {
      const outDir = path.join(root, "composite-out");
      const result = await call("pentimento_composite", {
        layers: [
          { path: basePath },
          { path: hiddenPath, visible: false },
          { path: overlayPath, opacity: 0.5 },
          { path: topPath, opacity: 0.25 },
        ],
        outputDir: outDir,
      });
      assert.notEqual(result.isError, true, textOf(result));
      const lines = linesOf(result);
      assert.equal(lines.length, 4);
      assert.equal(lines[0], "Wrote 1 file(s):");
      const file = filePathFromReply(result);
      assert.equal(file.width, 100);
      assert.equal(file.height, 80);
      assert.ok(file.filePath.endsWith("base-composite-1.png"));
      assert.equal(
        lines[2],
        "3 of 4 layers composited (layer 2 hidden).",
      );
      assert.equal(lines[3], "cost $0 (local, no model call)");
      const written = await sharpSize(file.filePath);
      assert.equal(written.width, 100);
      assert.equal(written.height, 80);

      const offsetError = await call("pentimento_composite", {
        layers: [{ path: basePath, left: 5 }],
        outputDir: outDir,
      });
      assert.equal(offsetError.isError, true);
      assert.match(textOf(offsetError), /offsets need fit "none"/);

      const outsideResult = await call("pentimento_composite", {
        layers: [{ path: basePath, left: 200 }],
        width: 100,
        height: 80,
        fit: "none",
        outputDir: outDir,
      });
      assert.notEqual(outsideResult.isError, true, textOf(outsideResult));
      assert.match(
        textOf(outsideResult),
        /0 of 1 layers composited \(1 outside the canvas\)\./,
      );
    }

    // contact_sheet: cell lines, grid size line and PNG dimensions.
    {
      const outDir = path.join(root, "sheet-out");
      const paths = [opaquePath, transparentPath, basePath];
      const result = await call("pentimento_contact_sheet", {
        paths,
        columns: 2,
        cell: 64,
        gap: 8,
        outputDir: outDir,
      });
      assert.notEqual(result.isError, true, textOf(result));
      const lines = linesOf(result);
      assert.equal(lines.length, 7);
      assert.equal(lines[0], "Wrote 1 file(s):");
      const file = filePathFromReply(result);
      assert.equal(file.width, 136);
      assert.equal(file.height, 136);
      assert.ok(file.filePath.endsWith("opaque-sheet-1.png"));
      assert.equal(lines[2], `cell 1: ${opaquePath}`);
      assert.equal(lines[3], `cell 2: ${transparentPath}`);
      assert.equal(lines[4], `cell 3: ${basePath}`);
      assert.equal(lines[5], "2 x 2");
      assert.equal(lines[6], "cost $0 (local, no model call)");
      const written = await sharpSize(file.filePath);
      assert.equal(written.width, 136);
      assert.equal(written.height, 136);
    }

    // split_check: close, diff region lines, shape mismatch, writes nothing.
    {
      const close = await call("pentimento_split_check", {
        sourcePath: whitePath,
        layerPaths: [whiteLayerPath],
      });
      assert.notEqual(close.isError, true, textOf(close));
      const closeLines = linesOf(close);
      assert.equal(closeLines.length, 2);
      assert.match(
        closeLines[0],
        /^Split check: close \(mean difference 0\.0 of 255\)\.$/,
      );
      assert.equal(closeLines[1], "cost $0 (local, no model call)");

      const diff = await call("pentimento_split_check", {
        sourcePath: whitePath,
        layerPaths: [blackLayerPath],
      });
      assert.notEqual(diff.isError, true, textOf(diff));
      const diffLines = linesOf(diff);
      assert.equal(diffLines.length, 8);
      assert.match(
        diffLines[0],
        /^Split check: notable \(mean difference 255\.0 of 255\)\.$/,
      );
      for (const line of diffLines.slice(1, 7)) {
        assert.match(
          line,
          /^Differs most at x \d+(?:\.\d)?% y \d+(?:\.\d)?% \(\d+(?:\.\d)?% x \d+(?:\.\d)?%\), diff 255\.0$/,
        );
      }
      assert.equal(diffLines[7], "cost $0 (local, no model call)");

      const shape = await call("pentimento_split_check", {
        sourcePath: sourceWidePath,
        layerPaths: [whitePath],
      });
      assert.notEqual(shape.isError, true, textOf(shape));
      const shapeLines = linesOf(shape);
      assert.equal(shapeLines.length, 3);
      assert.match(shapeLines[0], /^Split check: close /);
      assert.equal(
        shapeLines[1],
        "Shape mismatch: source 64x48, layers 64x64.",
      );
      assert.equal(shapeLines[2], "cost $0 (local, no model call)");
    }

    // Refusals: input outside the allowed folders.
    {
      const info = await call("pentimento_image_info", {
        paths: [outsidePath],
      });
      assert.equal(info.isError, true);
      assert.match(textOf(info), /outside the allowed folders/);

      const resize = await call("pentimento_resize", {
        path: outsidePath,
        width: 20,
        outputDir: path.join(root, "outside-input-out"),
      });
      assert.equal(resize.isError, true);
      assert.match(textOf(resize), /outside the allowed folders/);
    }

    // Refusals: outputDir outside the allowed folders is not created.
    {
      const badOut = path.join(outside, "should-not-exist");
      const result = await call("pentimento_resize", {
        path: opaquePath,
        width: 20,
        outputDir: badOut,
      });
      assert.equal(result.isError, true);
      assert.match(textOf(result), /outside the allowed folders/);
      await assert.rejects(fs.stat(badOut), "a bad outputDir must not be created");
    }

    // Refusals: fake PNG and SVG renamed .png are caught by magic bytes.
    {
      const fake = await call("pentimento_image_info", {
        paths: [fakePngPath],
      });
      assert.equal(fake.isError, true);
      assert.match(textOf(fake), /Unknown image format: expected PNG or JPEG/);

      const svg = await call("pentimento_image_info", {
        paths: [svgPngPath],
      });
      assert.equal(svg.isError, true);
      assert.match(textOf(svg), /Unknown image format: expected PNG or JPEG/);
    }

    // Refusals: hidden output folder below the allowed root is not created.
    {
      const hiddenOut = path.join(root, ".git", "out");
      const result = await call("pentimento_resize", {
        path: opaquePath,
        width: 20,
        outputDir: hiddenOut,
      });
      assert.equal(result.isError, true);
      assert.equal(
        textOf(result),
        `Output folder may not be inside a hidden folder: ${hiddenOut}`,
      );
      await assert.rejects(fs.stat(path.join(root, ".git")), /ENOENT/);
    }

    // Schema limits: crop and composite dimensions are capped at 12000.
    {
      const crop = localTools.find((candidate) => candidate.name === "pentimento_crop");
      assert.ok(crop, "missing pentimento_crop");
      assert.equal(
        crop.inputSchema.safeParse({
          path: opaquePath,
          left: 0,
          top: 0,
          width: 12000,
          height: 12000,
        }).success,
        true,
      );
      assert.equal(
        crop.inputSchema.safeParse({
          path: opaquePath,
          left: 0,
          top: 0,
          width: 12001,
          height: 10,
        }).success,
        false,
      );
      assert.equal(
        crop.inputSchema.safeParse({
          path: opaquePath,
          left: 0,
          top: 0,
          width: 10,
          height: 12001,
        }).success,
        false,
      );
      const composite = localTools.find(
        (candidate) => candidate.name === "pentimento_composite",
      );
      assert.ok(composite, "missing pentimento_composite");
      assert.equal(
        composite.inputSchema.safeParse({
          layers: [{ path: opaquePath }],
          width: 12000,
          height: 12000,
        }).success,
        true,
      );
      assert.equal(
        composite.inputSchema.safeParse({
          layers: [{ path: opaquePath }],
          width: 12001,
        }).success,
        false,
      );
      assert.equal(
        composite.inputSchema.safeParse({
          layers: [{ path: opaquePath }],
          height: 12001,
        }).success,
        false,
      );
    }

    // No local call spent budget or reached the stub runner.
    assert.equal(runnerCalls.length, 0, "the stub runner must never be called");
    assert.equal(budget.spent(), 0, "local tools must not spend budget");
  } finally {
    await client.close();
    await server.close();
  }
} finally {
  await fs.rm(tmp, { recursive: true, force: true });
}

console.log("local-tools checks passed");
