#!/bin/bash
# Music Drop bridge: sets itself up on first run, then starts.
#   tools/music-drop/run.sh                 live: Spotify + real AirDrop
#   tools/music-drop/run.sh --simulate      pretend Spotify and AirDrop (Lens Studio Preview)
#   tools/music-drop/run.sh --check-spotify / --check-airdrop "<name>" / --dump-airdrop   (M0 checks)
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="$(command -v python3.12 || command -v python3.11 || command -v python3.10 || command -v python3)"
if [ ! -x "$HERE/.venv/bin/python" ]; then
  echo "Setting up Python ($PY) in $HERE/.venv ..."
  "$PY" -m venv "$HERE/.venv"
  "$HERE/.venv/bin/pip" install -q --upgrade pip
  "$HERE/.venv/bin/pip" install -q -r "$HERE/requirements.txt"
fi
exec "$HERE/.venv/bin/python" -I "$HERE/bridge.py" "$@"
