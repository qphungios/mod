#!/bin/bash
# qphungios — local launcher (Linux)
cd "$(dirname "$0")" || exit 1
exec python3 app.py
