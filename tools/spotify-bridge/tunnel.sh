#!/bin/bash
# Gives the Spotify bridge a fixed HTTPS address for the Lens, through Pinggy Pro.
#
# The Lens reaches the bridge through this tunnel (SpotifyBridgeClient's Base Url).
# With a Pinggy Pro token that has a persistent subdomain attached, the address
# stays the same across restarts, so the Lens never needs a new Base Url.
# If the connection drops, this reconnects on its own after 2 seconds.
#
#   1. dashboard.pinggy.io: copy your access token; on dashboard.pinggy.io/domains,
#      drag your persistent subdomain onto that token
#   2. add a line to the .env next to this script (git ignores it):
#        PINGGY_TOKEN=<your token>
#   3. tools/spotify-bridge/tunnel.sh            (Ctrl+C twice to stop)
#
# Optional argument: the path of a different .env file to read the token from.
# PORT in that file (or the environment) overrides the bridge port, 8888.

HERE="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="${1:-$HERE/.env}"

# Read one KEY=value line from the .env without running the file.
env_value() {
  [ -f "$ENV_FILE" ] || return 0
  sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$ENV_FILE" | tail -1 | tr -d "\"'\r"
}

TOKEN="${PINGGY_TOKEN:-$(env_value PINGGY_TOKEN)}"
PORT="${PORT:-$(env_value PORT)}"
PORT="${PORT:-8888}"

if [ -z "$TOKEN" ]; then
  echo "tunnel: no PINGGY_TOKEN. Add PINGGY_TOKEN=<token> to $ENV_FILE" >&2
  exit 1
fi

echo "tunnel: forwarding Pinggy Pro to localhost:$PORT (reconnects if it drops; Ctrl+C twice to stop)"
while true; do
  ssh -p 443 \
    -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
    -o ExitOnForwardFailure=yes -o StrictHostKeyChecking=accept-new \
    -R0:localhost:"$PORT" "$TOKEN@pro.pinggy.io"
  echo "tunnel: disconnected at $(date +%H:%M:%S); reconnecting in 2 s"
  sleep 2
done
