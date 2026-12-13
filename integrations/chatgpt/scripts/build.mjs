import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const srcDir = path.join(rootDir, "src");
const distDir = path.join(rootDir, "dist");

async function build() {
  console.log("Building @codex/taskboard-chatgpt-integration...");

  await mkdir(path.join(distDir, "public"), { recursive: true });

  // 1. Bundle client code using esbuild (Zero CDN, bundles @modelcontextprotocol/ext-apps)
  console.log("  Bundling Ext-Apps client script with esbuild...");
  const bundleResult = await esbuild.build({
    entryPoints: [path.join(srcDir, "public", "client.js")],
    bundle: true,
    minify: true,
    format: "esm",
    write: false,
    target: ["es2022"],
  });

  const bundledClientJs = bundleResult.outputFiles[0].text;
  console.log(`  Client bundle created (${bundledClientJs.length} bytes)`);

  // 2. Read template board.html and inject bundled client script inline using replacer function
  // CRITICAL: Must use a replacer callback (() => inlineScript) rather than a replacement string
  // to avoid String.prototype.replace interpreting '$&', '$`', etc. within bundled JS as back-references.
  const boardTemplate = await readFile(path.join(srcDir, "public", "board.html"), "utf8");
  const finalHtml = boardTemplate.replace(
    '<script type="module" id="app-bundle"></script>',
    () => `<script type="module">\n${bundledClientJs}\n</script>`,
  );

  await writeFile(path.join(distDir, "public", "board.html"), finalHtml, "utf8");
  console.log("  Generated dist/public/board.html with inline Ext-Apps SDK bundle");

  // 3. Build server modules into dist (stdio only, no legacy HTTP/OAuth)
  const files = [
    { src: "taskboard-adapter.mjs", dist: "taskboard-adapter.js" },
    { src: "mcp-app.mjs", dist: "mcp-app.js" },
    { src: "stdio.mjs", dist: "stdio.js" },
  ];

  for (const file of files) {
    let content = await readFile(path.join(srcDir, file.src), "utf8");
    content = content
      .replace(/from\s+["']\.\/taskboard-adapter\.mjs["']/g, 'from "./taskboard-adapter.js"')
      .replace(/from\s+["']\.\/mcp-app\.mjs["']/g, 'from "./mcp-app.js"');

    await writeFile(path.join(distDir, file.dist), content, "utf8");
    console.log(`  Built dist/${file.dist}`);
  }

  // Build a self-contained server bundle for the ChatGPT Desktop local plugin.
  await esbuild.build({
    entryPoints: [path.join(srcDir, "stdio.mjs")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: ["node20"],
    outfile: path.join(distDir, "chatgpt-stdio.js"),
  });
  console.log("  Built dist/chatgpt-stdio.js with MCP dependencies bundled");

  // 4. Generate local stdio wrapper script for persistent supervisor restarts (contains zero secrets)
  // Uses single-quote shell quoting and requires explicit ALLOWED_PROJECT_IDS
  const wrapperScriptPath = path.join(distDir, "run-stdio.sh");
  const safeNodePath = process.execPath.replace(/'/g, "'\\''");
  const safeStdioPath = path.join(distDir, "stdio.js").replace(/'/g, "'\\''");
  const wrapperScript = `#!/bin/bash
# Local stdio runner wrapper for tunnel-client supervisor
# Preserves ALLOWED_PROJECT_IDS across supervisor restarts with zero credentials
if [ -z "\${ALLOWED_PROJECT_IDS}" ]; then
  echo "Error: ALLOWED_PROJECT_IDS environment variable must be set" >&2
  exit 1
fi
export ALLOWED_PROJECT_IDS="\${ALLOWED_PROJECT_IDS}"
exec '${safeNodePath}' '${safeStdioPath}'
`;

  await writeFile(wrapperScriptPath, wrapperScript, { encoding: "utf8", mode: 0o755 });
  await chmod(wrapperScriptPath, 0o755);
  console.log("  Generated dist/run-stdio.sh wrapper");

  console.log("Build complete! Primary runnable stdio artifact ready at dist/stdio.js");
}

build().catch((err) => {
  console.error("Build failed:", err);
  process.exit(1);
});
