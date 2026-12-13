#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

VERSION="${1:-$(node -p "require('./manifest.json').version")}"
OUT_DIR="$ROOT_DIR/dist"
XPI_NAME="zimbra-soap-connector-${VERSION}.xpi"
XPI_PATH="$OUT_DIR/$XPI_NAME"

mkdir -p "$OUT_DIR"
rm -f "$XPI_PATH"

zip -r -9 "$XPI_PATH" manifest.json LICENSE _locales src ui icons

if command -v sha256sum >/dev/null 2>&1; then
  (cd "$OUT_DIR" && sha256sum "$XPI_NAME" > SHA256SUMS.txt)
elif command -v shasum >/dev/null 2>&1; then
  (cd "$OUT_DIR" && shasum -a 256 "$XPI_NAME" > SHA256SUMS.txt)
fi

echo "Build OK : $XPI_PATH"
