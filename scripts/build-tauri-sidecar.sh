#!/usr/bin/env bash
#
# Build the Go backend as a Tauri v2 sidecar binary (v0.7.9 desktop).
#
# Tauri expects an external binary named `<name>-<target-triple>` (e.g.
# datadeck-aarch64-apple-darwin) in src-tauri/binaries/. This compiles the
# existing Go backend CGO-free for the host triple and places it there. The
# frontend is NOT embedded in the sidecar for desktop (Tauri serves the static
# export); the backend still serves its API only.
#
# Usage: scripts/build-tauri-sidecar.sh [output-triple]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION="$(tr -d '[:space:]' < VERSION)"
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
BUILD_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# Determine the Rust host triple (Tauri's sidecar naming). Fall back to a
# mapping from GOOS/GOARCH if rustc is unavailable.
TRIPLE="${1:-}"
if [ -z "$TRIPLE" ]; then
  if command -v rustc >/dev/null 2>&1; then
    TRIPLE="$(rustc -vV | sed -n 's/^host: //p')"
  else
    case "$(uname -s)-$(uname -m)" in
      Darwin-arm64) TRIPLE="aarch64-apple-darwin" ;;
      Darwin-x86_64) TRIPLE="x86_64-apple-darwin" ;;
      Linux-x86_64) TRIPLE="x86_64-unknown-linux-gnu" ;;
      Linux-aarch64) TRIPLE="aarch64-unknown-linux-gnu" ;;
      *) echo "ERROR: cannot determine target triple; pass it explicitly" >&2; exit 1 ;;
    esac
  fi
fi

# Map the Rust triple back to GOOS/GOARCH.
GOOS=""; GOARCH=""
case "$TRIPLE" in
  aarch64-apple-darwin) GOOS=darwin; GOARCH=arm64 ;;
  x86_64-apple-darwin) GOOS=darwin; GOARCH=amd64 ;;
  x86_64-unknown-linux-gnu) GOOS=linux; GOARCH=amd64 ;;
  aarch64-unknown-linux-gnu) GOOS=linux; GOARCH=arm64 ;;
  x86_64-pc-windows-msvc) GOOS=windows; GOARCH=amd64 ;;
  *) echo "ERROR: unsupported target triple $TRIPLE" >&2; exit 1 ;;
esac

OUT_DIR="$ROOT/frontend/src-tauri/binaries"
mkdir -p "$OUT_DIR"
OUT="$OUT_DIR/datadeck-backend-$TRIPLE"
[ "$GOOS" = "windows" ] && OUT="$OUT.exe"

LDFLAGS="-s -w \
  -X github.com/datadeck/datadeck/backend/internal/version.Version=$VERSION \
  -X github.com/datadeck/datadeck/backend/internal/version.Commit=$COMMIT \
  -X github.com/datadeck/datadeck/backend/internal/version.BuildDate=$BUILD_DATE \
  -X github.com/datadeck/datadeck/backend/internal/version.Channel=release"

echo "==> Building Go sidecar: $TRIPLE ($GOOS/$GOARCH) version=$VERSION"
( cd backend && CGO_ENABLED=0 GOOS="$GOOS" GOARCH="$GOARCH" \
    go build -trimpath -ldflags "$LDFLAGS" -o "$OUT" ./cmd/server )

chmod +x "$OUT"
echo "==> Sidecar ready: $OUT"
