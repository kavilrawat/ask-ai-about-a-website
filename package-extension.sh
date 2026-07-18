#!/bin/bash
# Package the Chrome extension into a zip file with manifest.json at the root.
set -euo pipefail
OUT="../ask-ai-about-a-website.zip"
ROOT_DIR="$(pwd)"

echo "Creating zip $OUT from $ROOT_DIR"
# Exclude macOS metadata and git files
zip -r "$OUT" . -x "*/.DS_Store" -x "*.git*"

echo "Created $OUT"
