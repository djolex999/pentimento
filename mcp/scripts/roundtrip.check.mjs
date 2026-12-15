import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createBudget } from "../dist/mcp/src/budget.js";
import { createPathGuard } from "../dist/mcp/src/paths.js";
import { createPentimentoServer } from "../dist/mcp/src/server.js";

function png(width, height) {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

const PNG_B64 = png(4, 3).toString("base64");

function textOf(result) {
  return result.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function inMemoryRoundtrip() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "pentimento-roundtrip-"));
  const root = path.join(tmp, "root");
  const outside = path.join(tmp, "outside");
  await fs.mkdir(root);
  await fs.mkdir(outside);

  const inputPath = path.join(root, "photo.png");
  await fs.writeFile(inputPath, png(800, 600));
  const outsidePath = path.join(outside, "outside.png");
  await fs.writeFile(outsidePath, png(10, 10));

  let mode = "fast";
  const calls = [];
  const runner = async (req) => {
    calls.push(req);
    if (mode === "slow") await delay(120);
    const count = req.op === "layers" ? (req.layerCount ?? 4) : 1;
    return {
      images: Array.from({ length: count }, () => ({
        mime: "image/png",
        data: PNG_B64,
      })),
      usage: null,
    };
  };

  const guard = createPathGuard({ allowedDirs: [root] });
  const budget = createBudget(1);
  const server = createPentimentoServer({
    runner,
    budget,
    guard,
    defaultOutDir: path.join(root, "default-out"),
    progressIntervalMs: 20,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);

  const client = new Client({ name: "pentimento-check", version: "0.0.0" });
  await client.connect(clientTransport);

  try {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 16, "expected 16 tools");
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      [
        "pentimento_composite",
        "pentimento_contact_sheet",
        "pentimento_crop",
        "pentimento_cutout",
        "pentimento_edit",
        "pentimento_estimate",
        "pentimento_image_info",
        "pentimento_map",
        "pentimento_mask_edit",
        "pentimento_resize",
        "pentimento_split",
        "pentimento_split_check",
        "pentimento_svg",
        "pentimento_transparent",
        "pentimento_trim",
        "pentimento_upscale",
      ].sort(),
    );
    const paidAnnotations = {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    };
    const localReadAnnotations = {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    };
    const localWriteAnnotations = {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    };
    const expectedAnnotations = {
      pentimento_split: paidAnnotations,
      pentimento_transparent: paidAnnotations,
      pentimento_edit: paidAnnotations,
      pentimento_mask_edit: paidAnnotations,
      pentimento_cutout: paidAnnotations,
      pentimento_map: paidAnnotations,
      pentimento_upscale: paidAnnotations,
      pentimento_svg: paidAnnotations,
      pentimento_estimate: localReadAnnotations,
      pentimento_image_info: localReadAnnotations,
      pentimento_split_check: localReadAnnotations,
      pentimento_resize: localWriteAnnotations,
      pentimento_crop: localWriteAnnotations,
      pentimento_trim: localWriteAnnotations,
      pentimento_composite: localWriteAnnotations,
      pentimento_contact_sheet: localWriteAnnotations,
    };
    for (const tool of tools) {
      const expected = expectedAnnotations[tool.name];
      assert.ok(expected, `no annotation expectation for ${tool.name}`);
      assert.equal(tool.annotations?.readOnlyHint, expected.readOnlyHint, tool.name);
      assert.equal(tool.annotations?.destructiveHint, expected.destructiveHint, tool.name);
      assert.equal(tool.annotations?.idempotentHint, expected.idempotentHint, tool.name);
      assert.equal(tool.annotations?.openWorldHint, expected.openWorldHint, tool.name);
      assert.equal(typeof tool.description, "string", tool.name);
      assert.ok(tool.description.length > 0, tool.name);
      assert.equal(tool.inputSchema.type, "object", tool.name);
      assert.equal(typeof tool.inputSchema.properties, "object", tool.name);
    }
    const splitTool = tools.find((tool) => tool.name === "pentimento_split");
    assert.ok(splitTool.inputSchema.properties.path, "split exposes path");
    assert.ok(splitTool.inputSchema.properties.parts, "split exposes parts");
    const upscaleTool = tools.find((tool) => tool.name === "pentimento_upscale");
    assert.ok(upscaleTool.inputSchema.properties.paths, "upscale exposes paths");
    const estimateTool = tools.find((tool) => tool.name === "pentimento_estimate");
    assert.ok(estimateTool.inputSchema.properties.tool, "estimate exposes tool");

    const out = path.join(root, "split-out");
    const split = await client.callTool({
      name: "pentimento_split",
      arguments: { path: inputPath, parts: 3, prompt: "test", outputDir: out },
    });
    assert.notEqual(split.isError, true, textOf(split));
    const splitText = textOf(split);
    assert.match(splitText, /Wrote 3 file\(s\):/);
    assert.match(splitText, /cost ≈/);
    const written = (await fs.readdir(out)).sort();
    assert.equal(written.length, 3);
    const realOut = await fs.realpath(out);
    for (const file of written) {
      assert.ok(
        splitText.includes(path.join(realOut, file)),
        `result text should name ${file}`,
      );
    }

    const bad = await client.callTool({
      name: "pentimento_split",
      arguments: { path: outsidePath, parts: 3, prompt: "x" },
    });
    assert.equal(bad.isError, true);
    assert.match(textOf(bad), /outside the allowed folders/);

    mode = "slow";
    const progress = [];
    const transparent = await client.callTool(
      { name: "pentimento_transparent", arguments: { prompt: "x", outputDir: path.join(root, "progress-out") } },
      undefined,
      { onprogress: (update) => progress.push(update) },
    );
    assert.notEqual(transparent.isError, true, textOf(transparent));
    assert.ok(progress.length >= 1, "expected at least one progress update");
    for (const update of progress) {
      assert.equal(typeof update.progress, "number");
      assert.match(update.message ?? "", /Waiting for the model… \d+s/);
    }
  } finally {
    await client.close();
    await server.close();
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

async function stdioSmoke() {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "pentimento-stdio-"));
  const serverPath = fileURLToPath(
    new URL("../dist/mcp/src/server.js", import.meta.url),
  );
  const env = { ...process.env, PENTIMENTO_MAX_USD: "1" };
  for (const key of [
    "PENTIMENTO_ALLOWED_DIRS",
    "PENTIMENTO_OUT_DIR",
    "GEMINI_API_KEY",
    "KIE_API_KEY",
    "NB3_PROVIDER",
  ]) {
    delete env[key];
  }

  const child = spawn(process.execPath, [serverPath], {
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });

  const stdoutLines = [];
  const responses = new Map();
  let protocolError = null;
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (;;) {
      const index = buffer.indexOf("\n");
      if (index === -1) break;
      const line = buffer.slice(0, index).replace(/\r$/, "");
      buffer = buffer.slice(index + 1);
      if (!line.trim()) continue;
      stdoutLines.push(line);
      try {
        const message = JSON.parse(line);
        if (message.id !== undefined) responses.set(message.id, message);
      } catch (error) {
        protocolError = error;
      }
    }
  });

  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  function waitForResponse(id, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const poll = () => {
        const response = responses.get(id);
        if (response !== undefined) return resolve(response);
        if (Date.now() - started > timeoutMs) {
          return reject(
            new Error(`timed out waiting for response ${id}; stderr: ${stderr}`),
          );
        }
        setTimeout(poll, 10);
      };
      poll();
    });
  }

  try {
    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "pentimento-smoke", version: "0.0.0" },
        },
      }) + "\n",
    );
    const initialized = await waitForResponse(1);
    assert.equal(initialized.result.serverInfo.name, "pentimento");

    child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) +
        "\n",
    );
    child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) +
        "\n",
    );
    const listed = await waitForResponse(2);
    assert.equal(listed.result.tools.length, 16);

    assert.equal(protocolError, null, "stdout must contain only JSON-RPC lines");
    assert.equal(stdoutLines.length, 2, "stdout must carry only protocol replies");
    for (const line of stdoutLines) {
      const message = JSON.parse(line);
      assert.equal(message.jsonrpc, "2.0");
    }
    assert.match(
      stderr,
      /pentimento-mcp ready \(cap \$1\.00\)/,
      `missing ready line; stderr: ${stderr}`,
    );
  } finally {
    child.stdin.end();
    if (child.exitCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          resolve();
        }, 2000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill("SIGTERM");
      });
    }
    await fs.rm(cwd, { recursive: true, force: true });
  }
}

await inMemoryRoundtrip();
await stdioSmoke();
console.log("roundtrip checks passed");
