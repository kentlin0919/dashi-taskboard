import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { createTaskboardAdapter } from "./taskboard-adapter.mjs";
import { createMcpApp } from "./mcp-app.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runStdioServer(options = {}) {
  const htmlPath = options.boardHtmlPath
    ?? path.join(__dirname, "public", "board.html");

  let boardHtml;
  try {
    boardHtml = await readFile(htmlPath, "utf8");
  } catch (err) {
    console.error(`[taskboard-stdio] Failed to load board UI template from ${htmlPath}: ${err.message}`);
    process.exit(1);
  }

  const adapter = createTaskboardAdapter({
    baseUrl: options.taskboardUrl,
    runtimeFile: options.runtimeFile,
    allowedProjectIds: options.allowedProjectIds,
  });

  const app = createMcpApp({
    adapter,
    boardHtml,
    currentUser: "tunnel-user",
  });

  const transport = new StdioServerTransport();

  process.on("SIGINT", () => {
    transport.close().catch(() => {});
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    transport.close().catch(() => {});
    process.exit(0);
  });

  await app.connect(transport);
  console.error("[taskboard-stdio] Codex Taskboard MCP Server connected via STDIO");
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  runStdioServer().catch((err) => {
    console.error("[taskboard-stdio] Fatal error:", err.message);
    process.exit(1);
  });
}
