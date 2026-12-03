#!/usr/bin/env bash
set -euo pipefail

REPO="${T3_PERSONAL_REPO:-harry924/t3code}"
TAG="${T3_PERSONAL_TAG:-personal-latest}"
APP_DEST="/Applications/T3 Code.app"

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) is required. Install with: brew install gh" >&2
  exit 1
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

echo "Downloading latest macOS arm64 DMG from $REPO ($TAG)..."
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

if pgrep -x "T3 Code" >/dev/null 2>&1; then
  echo "Quitting running T3 Code..."
  osascript -e 'tell application "T3 Code" to quit' || true
  sleep 2
fi

if pgrep -x "T3 Code (Nightly)" >/dev/null 2>&1; then
  echo "Note: 'T3 Code (Nightly)' is still running. Quit Nightly before launching your personal build so only one server uses ~/.t3/userdata."
fi

echo "Installing to $APP_DEST..."
rm -rf "$APP_DEST"
ditto "$APP_SRC" "$APP_DEST"
xattr -cr "$APP_DEST"

echo "Installed $APP_DEST successfully!"
if ! pgrep -x "T3 Code (Nightly)" >/dev/null 2>&1; then
  open "$APP_DEST"
fi
