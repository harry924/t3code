#!/usr/bin/env bash
set -euo pipefail

REPO="${T3_PERSONAL_REPO:-harry924/t3code}"
TAG="${T3_PERSONAL_TAG:-}"
INSTALL_DIR="${T3_INSTALL_DIR:-$HOME/.local/lib/t3-personal}"
BIN_LINK="${T3_BIN_LINK:-$HOME/.local/bin/t3}"
APPIMAGE_DEST="${T3_APPIMAGE_DEST:-$HOME/Applications/T3-Code-Personal.AppImage}"

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) is required." >&2
  exit 1
fi

if [[ -z "$TAG" ]]; then
  TAG="$(gh release list --repo "$REPO" --limit 20 --json tagName --jq '[.[].tagName | select(test("^v[0-9]+\\.[0-9]+\\.[0-9]+-nightly\\.[0-9]{8}\\.[0-9]+$"))][0] // ""')"
  if [[ -z "$TAG" ]]; then
    echo "Error: no personal nightly release found in $REPO." >&2
    exit 1
  fi
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Downloading Linux x64 CLI archive and AppImage from $REPO ($TAG)..."
gh release download "$TAG" --repo "$REPO" --pattern "*linux-x64*.tar.gz" --pattern "*.AppImage" --dir "$TMP_DIR"

ARCHIVE_PATH="$(find "$TMP_DIR" -maxdepth 1 -name '*.tar.gz' | head -n 1)"
if [[ -z "$ARCHIVE_PATH" ]]; then
  echo "Error: no linux-x64 .tar.gz asset found in release $TAG." >&2
  exit 1
fi

STAGE_DIR="$TMP_DIR/extracted"
mkdir -p "$STAGE_DIR"
tar -xzf "$ARCHIVE_PATH" -C "$STAGE_DIR"

T3_BIN="$(find "$STAGE_DIR" -maxdepth 3 -type f -name 't3' | head -n 1)"
if [[ -z "$T3_BIN" ]]; then
  echo "Error: could not find 't3' binary in archive." >&2
  exit 1
fi
ROOT_DIR="$(dirname "$T3_BIN")"

mkdir -p "$(dirname "$INSTALL_DIR")" "$(dirname "$BIN_LINK")"
rm -rf "${INSTALL_DIR}.new"
cp -a "$ROOT_DIR" "${INSTALL_DIR}.new"
rm -rf "$INSTALL_DIR"
mv "${INSTALL_DIR}.new" "$INSTALL_DIR"
ln -sfn "$INSTALL_DIR/t3" "$BIN_LINK"

echo "Installed personal t3 CLI ($TAG) to $INSTALL_DIR (linked at $BIN_LINK):"
"$BIN_LINK" --version || true

APPIMAGE_PATH="$(find "$TMP_DIR" -maxdepth 1 -name '*.AppImage' | head -n 1 || true)"
if [[ -n "$APPIMAGE_PATH" ]]; then
  mkdir -p "$(dirname "$APPIMAGE_DEST")"
  install -m 755 "$APPIMAGE_PATH" "$APPIMAGE_DEST"
  echo "Installed personal Desktop AppImage to $APPIMAGE_DEST"
fi

echo "Once running this build, future updates can be installed via the in-app Update button (or 't3 update --channel nightly')."
