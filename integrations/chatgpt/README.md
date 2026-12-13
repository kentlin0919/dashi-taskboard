# Codex Taskboard — ChatGPT MCP Integration

Official Model Context Protocol (MCP) server for connecting Codex Taskboard with ChatGPT via **Secure MCP Tunnel (STDIO)** and Ext-Apps interactive Kanban UI.

## Architecture

- **Private STDIO Mode**: Runs locally under official `tunnel-client` via `StdioServerTransport`. Connects directly to the OpenAI Secure MCP Tunnel control plane via outbound HTTPS. Requires no inbound firewall ports or public IP.
- **MCP Ext-Apps Standard Bridge**: Embedded UI resource `ui://taskboard/board.html` bundled via `esbuild` importing the official `@modelcontextprotocol/ext-apps` `App` class. Uses `app.connect()`, `app.callServerTool()`, `app.ontoolresult`, and `app.ontoolinput` with zero CDN dependencies.
- **Full Status Coverage**: Backlog, To Do, In Progress, In Review, Blocked, Done, Canceled.
- **Narrow Tools**:
  - `open_taskboard`: Opens Kanban UI with global and thread entrypoint metadata.
  - `list_taskboard_projects`: Lists authorized Taskboard projects in allowlist.
  - `list_taskboard_tasks`: Queries tasks filtered by project and status.
  - `get_taskboard_task`: Retrieves task details, comments, and version.
  - `list_taskboard_comments`: Lists comments on a task with body and author (supports cursor pagination).
  - `add_taskboard_comment`: Adds a comment using schema-compliant `body` and performs explicit readback verification across comment pagination pages.
  - `set_taskboard_task_status`: Updates status with optimistic version check, preserves 5-field `threadBinding`, and verifies status, version, and bindings on readback.
  - *No generic HTTP proxy or shell execution tools.*

## Configuration

Set the following environment variables as needed:

| Variable | Description | Default |
| --- | --- | --- |
| `ALLOWED_PROJECT_IDS` | **Required.** Comma-separated list of allowed project IDs | None (fails closed) |
| `CODEX_TASKBOARD_RUNTIME_FILE` | Exact path to `launcher-runtime.json` | `~/Library/Application Support/Codex Taskboard/launcher-runtime.json` |
| `OPENAI_RUNTIME_API_KEY` | Runtime API key reference or environment variable for Secure MCP Tunnel | Unset |
| `OPENAI_RUNTIME_API_KEY_FILE` | File path containing the runtime API key | Unset |

## Quick Start

### 1. Build

```bash
npm run build
```

This compiles:
- `dist/stdio.js`: STDIO server for Secure MCP Tunnel.
- `dist/chatgpt-stdio.js`: self-contained STDIO server bundle for the ChatGPT Desktop plugin.
- `dist/run-stdio.sh`: Executable runner preserving `ALLOWED_PROJECT_IDS` across supervisor restarts.
- `dist/public/board.html`: MCP Apps web component with bundled Ext-Apps SDK.

### 2. Install the local plugin in ChatGPT Desktop

1. Install the package dependencies:
   ```bash
   npm ci
   ```
2. Build the server and UI bundle:
   ```bash
   npm run build
   ```
3. Restart ChatGPT Desktop, open the Plugins Directory, choose the `Codex Taskboard` local marketplace, and install `Codex Taskboard`.
4. Open a new chat. The `open_taskboard` tool registers both a global sidebar entry and a conversation panel entry.

The repo root `.agents/plugins/marketplace.json` exposes this package to ChatGPT Desktop. `mcp.json` starts the local STDIO server and limits access to the confirmed project ID `da1011cd-4307-4d52-affc-83e5930b62a9`. The local Taskboard app must be running with its launcher runtime descriptor at `~/Library/Application Support/Codex Taskboard/launcher-runtime.json`. Node.js 20 or newer is required.

### 3. Connect ChatGPT on the web through Secure MCP Tunnel

1. Create a tunnel in [Platform tunnel settings](https://platform.openai.com/settings/organization/tunnels).
2. Start the managed tunnel runtime:
   ```bash
   node scripts/tunnel.mjs start --tunnel-id <your-tunnel-id> --allowed-project-ids da1011cd-4307-4d52-affc-83e5930b62a9 --key-file /path/to/runtime-key.txt
   ```
3. Check runtime status:
   ```bash
   node scripts/tunnel.mjs status
   ```
4. In ChatGPT on the web, open **Plugins** → **+** → **Add custom MCP server**.
5. Enter a name, choose **Tunnel** under Connection, select the configured tunnel (or enter its tunnel ID), configure authentication, acknowledge the risk warning, and select **Create as a plugin**.
6. Install the resulting plugin. In a new conversation, type `@` and select the plugin to use its tools. Keep the runtime running while using the plugin.
7. Stop the runtime only when you are finished using the web integration:
   ```bash
   node scripts/tunnel.mjs stop
   ```

This custom MCP connection flow is currently available on ChatGPT web for Business and Enterprise/Edu workspaces, subject to workspace role permissions. See [Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).
