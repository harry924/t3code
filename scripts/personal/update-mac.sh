#!/usr/bin/env bash
set -euo pipefail

REPO="${T3_PERSONAL_REPO:-harry924/t3code}"
TAG="${T3_PERSONAL_TAG:-}"

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) is required. Install with: brew install gh" >&2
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
MOUNT_POINT=""
cleanup() {
  if [[ -n "$MOUNT_POINT" ]] && [[ -d "$MOUNT_POINT" ]]; then
    hdiutil detach "$MOUNT_POINT" -quiet || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

echo "Downloading macOS arm64 DMG from $REPO ($TAG)..."
gh release download "$TAG" --repo "$REPO" --pattern "*.dmg" --dir "$TMP_DIR"

DMG_PATH="$(find "$TMP_DIR" -maxdepth 1 -name '*.dmg' | head -n 1)"
if [[ -z "$DMG_PATH" ]]; then
  echo "Error: no .dmg asset found in release $TAG." >&2
  exit 1
fi

echo "Mounting $(basename "$DMG_PATH")..."
MOUNT_POINT="$(hdiutil attach "$DMG_PATH" -nobrowse -plist | plutil -extract system-entities xml1 -o - - | grep -A1 '<key>mount-point</key>' | tail -n1 | sed -E 's/.*<string>(.*)<\/string>.*/\1/')"
if [[ -z "$MOUNT_POINT" ]] || [[ ! -d "$MOUNT_POINT" ]]; then
  echo "Error: failed to mount DMG." >&2
  exit 1
fi

APP_SRC="$(find "$MOUNT_POINT" -maxdepth 1 -name '*.app' | head -n 1)"
if [[ -z "$APP_SRC" ]]; then
  echo "Error: no .app bundle found inside DMG." >&2
  exit 1
fi

APP_NAME="$(basename "$APP_SRC")"
APP_PROC="${APP_NAME%.app}"
APP_DEST="/Applications/$APP_NAME"

if pgrep -x "$APP_PROC" >/dev/null 2>&1; then
  echo "Quitting running $APP_PROC..."
  osascript -e "tell application \"$APP_PROC\" to quit" || true
  sleep 2
fi

echo "Installing to $APP_DEST..."
rm -rf "$APP_DEST"
ditto "$APP_SRC" "$APP_DEST"
xattr -cr "$APP_DEST"

echo "Installed $APP_DEST ($TAG) successfully!"
open "$APP_DEST"
