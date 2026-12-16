#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "$0")/.." && pwd)

if [ "$EUID" -ne 0 ] && ! command -v sudo >/dev/null 2>&1; then
  echo "error: run as root, or as a user with sudo installed"
  exit 1
fi
SUDO=""
if [ "$EUID" -ne 0 ]; then SUDO="sudo"; fi

cd "$SCRIPT_DIR"

echo "pulling latest code..."
git pull --ff-only || { echo "git pull failed (local changes or no repo) - resolve it manually"; exit 1; }

echo "updating dependencies..."
npm ci

echo "building..."
npm run build

if grep -Eq '^OPENROUTER_API_KEY=.+' .env 2>/dev/null || [ ! -d tools/venv ]; then
  echo "AI key found - updating python transcriber..."
  if [ ! -d tools/venv ]; then
    python3 -m venv tools/venv
  fi
  tools/venv/bin/pip install -q -r tools/requirements.txt
fi

echo "restarting service..."
$SUDO systemctl restart voice-recorder

echo "done - check: systemctl status voice-recorder"
