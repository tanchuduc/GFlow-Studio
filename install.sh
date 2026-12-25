#!/usr/bin/env bash
set -euo pipefail

SOURCE_DIR="$(cd "$(dirname "$0")" && pwd)"
TARGET_DIR="$HOME/.gemini/config/plugins/gflow"

echo "Installing GFlow Studio plugin to $TARGET_DIR..."

if [ "$SOURCE_DIR" != "$TARGET_DIR" ]; then
  mkdir -p "$TARGET_DIR"
  rsync -a --delete \
    --exclude='node_modules' \
    --exclude='data' \
    --exclude='.git' \
    --exclude='release' \
    --exclude='update-tmp' \
    "$SOURCE_DIR/" "$TARGET_DIR/"
fi

cd "$TARGET_DIR/studio"
if [ -f package-lock.json ]; then
  npm ci --omit=dev
else
  npm install --omit=dev
fi

echo "GFlow Studio installed successfully! Restart or reload Antigravity to see GFlow Studio."
