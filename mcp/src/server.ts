#!/usr/bin/env node
import os from "node:os";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { runKie } from "../../lib/kie";
import { runNb3, type Nb3Request, type Nb3Result } from "../../lib/nb3";
import { createBudget, readCapFromEnv } from "./budget";
import { createPathGuard, readAllowedDirs } from "./paths";
import { assertSafeWorkingDir } from "./startup";
import { createTools, type ToolDeps } from "./tools";

export type PentimentoServerDeps = ToolDeps;

const KIE_OPS: ReadonlySet<Nb3Request["op"]> = new Set([
  "transparent",
  "layers",
  "edit",
]);

// Same provider rule as app/api/nb3/route.ts: Kie where it supports the op,
// Google otherwise.
function defaultRunner(req: Nb3Request): Promise<Nb3Result> {
  const useKie = process.env.NB3_PROVIDER === "kie" && KIE_OPS.has(req.op);
  return useKie ? runKie(req) : runNb3(req);
}

export function createPentimentoServer(deps: PentimentoServerDeps): McpServer {
  const server = new McpServer({ name: "pentimento", version: "0.1.0" });
  for (const tool of createTools(deps)) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      tool.handler,
    );
  }
  return server;
}

async function main(): Promise<void> {
  const cap = readCapFromEnv(process.env);
  assertSafeWorkingDir(process.cwd(), os.homedir(), process.env);
  const cwd = process.cwd();
  const guard = createPathGuard({
    allowedDirs: readAllowedDirs(cwd, process.env),
  });
  const defaultOutDir =
    process.env.PENTIMENTO_OUT_DIR ?? path.join(cwd, "pentimento-out");
  const server = createPentimentoServer({
    runner: defaultRunner,
    budget: createBudget(cap),
    guard,
    defaultOutDir,
  });
  await server.connect(new StdioServerTransport());
  console.error(`pentimento-mcp ready (cap $${cap.toFixed(2)})`);
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Unexpected error");
    process.exit(1);
  });
}
