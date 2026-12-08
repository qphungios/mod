#!/bin/bash
# OGBHAGWAN — local launcher (macOS)
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-8080}"

if ! command -v python3 >/dev/null 2>&1; then
  echo ""
  echo "  Python 3 not found."
  echo "  Install it from https://www.python.org/downloads/  (3.9 or newer)"
  echo ""
  read -n 1 -s -r -p "  Press any key to close..."
  exit 1
fi

VER=$(python3 -c 'import sys;print(sys.version_info[0]*100+sys.version_info[1])' 2>/dev/null)
if [ "${VER:-0}" -lt 309 ]; then
  echo ""
  echo "  Your Python is too old (need 3.9+). Install a newer one from python.org"
  echo ""
  read -n 1 -s -r -p "  Press any key to close..."
  exit 1
fi

( sleep 2; open "http://127.0.0.1:${PORT}" >/dev/null 2>&1 ) &
exec python3 app.py
