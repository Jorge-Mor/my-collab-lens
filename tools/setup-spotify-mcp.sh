#!/usr/bin/env bash
# Connects the Spotify MCP server to this project for Claude Code, Cursor and Codex.
# The MCP config files are gitignored (they hold each machine's Lens Studio token),
# so every collaborator runs this once after cloning/pulling.
#
# Usage:  ./tools/setup-spotify-mcp.sh
# Then restart your agent; it will prompt you to sign in to Spotify (OAuth) on first use.
set -euo pipefail
cd "$(dirname "$0")/.."
npx -y add-mcp 'https://mcp-gateway-external-pilot.spotify.net/mcp' \
  -n spotify -a claude-code -a cursor -a codex --yes
