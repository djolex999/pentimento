#!/usr/bin/env node
import os from "node:os";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createBudget, readCapFromEnv } from "./budget";
import { createPathGuard, readAllowedDirs } from "./paths";
import { createRunner } from "./runner";
import { assertSafeWorkingDir } from "./startup";
import { createLocalTools } from "./local-tools";
import { createTools, type ToolDeps } from "./tools";

export type PentimentoServerDeps = ToolDeps;

export function createPentimentoServer(deps: PentimentoServerDeps): McpServer {
  const server = new McpServer({ name: "pentimento", version: "0.1.0" });
  for (const tool of [...createTools(deps), ...createLocalTools(deps)]) {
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
    runner: createRunner(process.env),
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
