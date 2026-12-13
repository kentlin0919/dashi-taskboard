#!/bin/sh
set -eu

if [ -z "${PLUGIN_ROOT:-}" ]; then
  echo "PLUGIN_ROOT is not set" >&2
  exit 1
fi

for node_bin in "$(command -v node 2>/dev/null || true)" "${HOME:-}/.local/bin/node" /opt/homebrew/bin/node /usr/local/bin/node; do
  if [ -n "$node_bin" ] && [ -x "$node_bin" ]; then
    exec "$node_bin" "$PLUGIN_ROOT/dist/chatgpt-stdio.js"
  fi
done

echo "Node.js 20 or newer is required to run Codex Taskboard in ChatGPT Desktop" >&2
exit 127
