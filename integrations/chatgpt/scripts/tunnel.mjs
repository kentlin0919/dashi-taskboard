#!/usr/bin/env node

/**
 * Taskboard ChatGPT Integration - Official Tunnel Client Runtime Helper.
 * Manages long-lived supervised MCP runtimes using the official tunnel-client CLI:
 *   - tunnel-client runtimes connect
 *   - tunnel-client runtimes status --json
 *   - tunnel-client runtimes stop
 *
 * Security:
 * - API keys are strictly referenced by file:/path or env:VAR; never read into JS memory or printed.
 * - Stdio wrapper script dist/run-stdio.sh preserves ALLOWED_PROJECT_IDS across supervisor restarts with zero credentials.
 * - Strict single-quote shell quoting is used for wrapper content and commands.
 * - Fails closed: ALLOWED_PROJECT_IDS must be explicitly supplied.
 */

import { spawn } from "node:child_process";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const DEFAULT_BINARY_PATH = "/Users/kent/Documents/Codex/2026-09-26/x20-2/tunnel-client/tunnel-client";
const binaryPath = process.env.TUNNEL_CLIENT_BIN ?? DEFAULT_BINARY_PATH;
const distDir = path.join(rootDir, "dist");
const stdioServerPath = path.join(distDir, "stdio.js");
const wrapperScriptPath = path.join(distDir, "run-stdio.sh");

function shellQuote(str) {
  return `'${String(str).replace(/'/g, "'\\''")}'`;
}

function parseArgs(args) {
  const parsed = {
    command: args[0] || "help",
    alias: "taskboard",
    profile: "taskboard",
    tunnelId: null,
    runtimeApiKeyRef: null,
    keyFile: null,
    allowedProjectIds: process.env.ALLOWED_PROJECT_IDS || null,
  };

  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--alias" && i + 1 < args.length) {
      parsed.alias = args[++i];
    } else if (arg === "--tunnel-id" && i + 1 < args.length) {
      parsed.tunnelId = args[++i];
    } else if (arg === "--profile" && i + 1 < args.length) {
      parsed.profile = args[++i];
    } else if (arg === "--runtime-api-key" && i + 1 < args.length) {
      parsed.runtimeApiKeyRef = args[++i];
    } else if (arg === "--key-file" && i + 1 < args.length) {
      parsed.keyFile = args[++i];
    } else if (arg === "--allowed-project-ids" && i + 1 < args.length) {
      parsed.allowedProjectIds = args[++i];
    }
  }

  return parsed;
}

function resolveKeyReference(runtimeApiKeyRef, keyFile) {
  if (runtimeApiKeyRef) {
    if (!runtimeApiKeyRef.startsWith("file:") && !runtimeApiKeyRef.startsWith("env:")) {
      throw new Error("--runtime-api-key must use 'file:/absolute/path' or 'env:NAME'");
    }
    return runtimeApiKeyRef;
  }

  if (keyFile) {
    const absPath = path.resolve(keyFile);
    if (!existsSync(absPath)) {
      throw new Error(`Key file does not exist: ${absPath}`);
    }
    // Return reference only, do NOT read file content into JS
    return `file:${absPath}`;
  }

  if (process.env.OPENAI_RUNTIME_API_KEY_FILE) {
    const absPath = path.resolve(process.env.OPENAI_RUNTIME_API_KEY_FILE);
    if (!existsSync(absPath)) {
      throw new Error(`OPENAI_RUNTIME_API_KEY_FILE does not exist: ${absPath}`);
    }
    return `file:${absPath}`;
  }

  if (process.env.OPENAI_RUNTIME_API_KEY) {
    return "env:OPENAI_RUNTIME_API_KEY";
  }

  return null;
}

function ensureWrapperScript(allowedProjectIds) {
  const safeProjectIds = String(allowedProjectIds).replace(/'/g, "'\\''");
  const safeNodePath = process.execPath.replace(/'/g, "'\\''");
  const safeStdioPath = stdioServerPath.replace(/'/g, "'\\''");

  const content = `#!/bin/bash
# Local stdio runner wrapper for tunnel-client supervisor
# Preserves ALLOWED_PROJECT_IDS across supervisor restarts with zero credentials
export ALLOWED_PROJECT_IDS='${safeProjectIds}'
exec '${safeNodePath}' '${safeStdioPath}'
`;
  writeFileSync(wrapperScriptPath, content, { encoding: "utf8", mode: 0o755 });
  chmodSync(wrapperScriptPath, 0o755);
}

async function runCli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath, args, {
      stdio: "inherit",
      env: process.env,
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`tunnel-client exited with code ${code}`));
    });
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (!existsSync(binaryPath)) {
    console.error(`Error: tunnel-client binary not found at ${binaryPath}`);
    process.exit(1);
  }

  if (!existsSync(stdioServerPath)) {
    console.error(`Error: built stdio server not found at ${stdioServerPath}. Please run 'npm run build' first.`);
    process.exit(1);
  }

  switch (options.command) {
    case "start":
    case "connect": {
      if (!options.tunnelId) {
        console.error("Error: --tunnel-id is required for start/connect");
        console.error("Usage: node scripts/tunnel.mjs start --tunnel-id <id> --allowed-project-ids <ids> [--key-file <path>] [--alias <alias>]");
        process.exit(1);
      }

      if (!options.allowedProjectIds) {
        console.error("Error: --allowed-project-ids is required for start/connect (or set ALLOWED_PROJECT_IDS env var).");
        console.error("Example: node scripts/tunnel.mjs start --tunnel-id <id> --allowed-project-ids local,da1011cd-4307-4d52-affc-83e5930b62a9");
        process.exit(1);
      }

      const keyRef = resolveKeyReference(options.runtimeApiKeyRef, options.keyFile);
      if (!keyRef) {
        console.error("Error: Runtime API key reference is required.");
        console.error("Provide --key-file <path>, --runtime-api-key file:<path>|env:<NAME>, or set OPENAI_RUNTIME_API_KEY.");
        process.exit(1);
      }

      ensureWrapperScript(options.allowedProjectIds);

      console.log(`Connecting managed tunnel runtime (alias: '${options.alias}', profile: '${options.profile}')...`);
      const connectArgs = [
        "runtimes", "connect",
        "--alias", options.alias,
        "--tunnel-id", options.tunnelId,
        "--mcp-command", shellQuote(wrapperScriptPath),
        "--runtime-api-key", keyRef,
        "--profile", options.profile,
      ];

      await runCli(connectArgs);
      console.log("\nInspecting runtime status:");
      await runCli(["runtimes", "status", options.alias, "--json"]);
      break;
    }

    case "status": {
      console.log(`Checking managed tunnel runtime status for alias '${options.alias}'...`);
      try {
        await runCli(["runtimes", "status", options.alias, "--json"]);
      } catch (err) {
        console.error(err.message);
        process.exit(1);
      }
      break;
    }

    case "stop": {
      console.log(`Stopping managed tunnel runtime for alias '${options.alias}'...`);
      try {
        await runCli(["runtimes", "stop", options.alias]);
        console.log(`Runtime '${options.alias}' stopped successfully.`);
      } catch (err) {
        console.error(err.message);
        process.exit(1);
      }
      break;
    }

    case "help":
    default: {
      console.log("Usage: node scripts/tunnel.mjs <command> [options]");
      console.log("\nCommands:");
      console.log("  start|connect    Start/connect managed long-lived supervised tunnel runtime");
      console.log("  status           Check status of managed runtime (--json)");
      console.log("  stop             Stop managed tunnel runtime");
      console.log("\nOptions:");
      console.log("  --tunnel-id <id>            Required for start");
      console.log("  --allowed-project-ids <ids> Required for start (comma-separated project IDs, fails closed)");
      console.log("  --key-file <path>           Path to runtime key file (passed as reference, never read into JS)");
      console.log("  --runtime-api-key <ref>     Key reference: file:/path or env:NAME");
      console.log("  --alias <name>              Local runtime alias (default: taskboard)");
      console.log("  --profile <name>            Tunnel profile name (default: taskboard)");
      break;
    }
  }
}

main().catch((err) => {
  console.error("Execution error:", err.message);
  process.exit(1);
});
