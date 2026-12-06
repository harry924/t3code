#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
APP_NAME="T3 Code (Nightly).app"
APP_DEST="/Applications/${APP_NAME}"
REPO_SLUG="${T3_PERSONAL_REPO:-harry924/t3code}"

if [[ -f "$HOME/.config/vite-plus/env" ]]; then
  # shellcheck source=/dev/null
  . "$HOME/.config/vite-plus/env"
fi

cd "$REPO_ROOT"

BASE_VERSION="$(node -p "const v = require('./apps/desktop/package.json').version.replace(/[-+].*$/, ''); const [maj, min, pat] = v.split('.').map(Number); [maj, min, pat + 1].join('.')")"
DATE_STR="$(date -u +%Y%m%d)"
SEQ_STR="$((10#$(date -u +%H%M%S)))"
VERSION="${T3_LOCAL_BUILD_VERSION:-${BASE_VERSION}-nightly.${DATE_STR}.${SEQ_STR}}"

echo "Building local macOS arm64 T3 Code app: ${VERSION}"

# Reuse the compiled resource-monitor binary from the installed app when Rust is not installed.
MONITOR_TARGET="native/resource-monitor/target/aarch64-apple-darwin/release/t3-resource-monitor"
REUSE_MONITOR="false"
if [[ -f "$MONITOR_TARGET" ]]; then
  REUSE_MONITOR="true"
elif [[ -f "${APP_DEST}/Contents/Resources/resource-monitor/t3-resource-monitor" ]]; then
  mkdir -p "$(dirname "$MONITOR_TARGET")"
  cp "${APP_DEST}/Contents/Resources/resource-monitor/t3-resource-monitor" "$MONITOR_TARGET"
  REUSE_MONITOR="true"
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

T3CODE_DESKTOP_REUSE_RESOURCE_MONITOR="$REUSE_MONITOR" \
T3CODE_DESKTOP_UPDATE_REPOSITORY="$REPO_SLUG" \
node scripts/build-desktop-artifact.ts \
  --platform mac \
  --target dir \
  --arch arm64 \
  --build-version "$VERSION" \
  --output-dir "$TMP_DIR/release-mac"

BUILT_APP="$(find "$TMP_DIR/release-mac" -maxdepth 3 -name '*.app' -type d | head -n 1)"
if [[ -z "$BUILT_APP" ]]; then
  echo "Error: could not find built .app bundle in $TMP_DIR/release-mac." >&2
  exit 1
fi

# Ad-hoc signatures change every build, so macOS would re-ask for keychain and folder access after
# each update. scripts/personal/setup-mac-signing.sh creates a stable identity that also works over ssh.
SIGN_KEYCHAIN="$HOME/Library/Keychains/t3-personal-signing.keychain-db"
if [[ -f "$SIGN_KEYCHAIN" ]]; then
  security unlock-keychain -p "$(cat "$HOME/.t3/signing/keychain-password")" "$SIGN_KEYCHAIN"
  SIGN_IDENTITY="$(security find-identity -p codesigning "$SIGN_KEYCHAIN" | awk '$1 == "1)" { print $2 }')"
  codesign --force --deep --keychain "$SIGN_KEYCHAIN" --sign "$SIGN_IDENTITY" "$BUILT_APP"
else
  echo "Warning: run scripts/personal/setup-mac-signing.sh once, or macOS keeps re-asking for keychain and folder access." >&2
fi

mkdir -p "$HOME/.t3"
git -C "$REPO_ROOT" rev-parse HEAD > "$HOME/.t3/personal-build-commit"

# Quitting the app kills the terminal this may be running in (e.g. the update button), so finish detached from it.
INSTALL_LOG="$HOME/Library/Logs/t3-personal-install.log"
echo "Swapping in the new app; T3 Code (Nightly) will quit and relaunch (log: $INSTALL_LOG)."
trap '' HUP INT TERM PIPE
exec >>"$INSTALL_LOG" 2>&1
echo "--- $(date) installing ${VERSION}"

echo "Quitting running T3 Code (Nightly)..."
osascript -e 'tell application "T3 Code (Nightly)" to quit' >/dev/null 2>&1 || true
sleep 1

echo "Installing to ${APP_DEST}..."
rm -rf "${APP_DEST}.new"
ditto "$BUILT_APP" "${APP_DEST}.new"
rm -rf "$APP_DEST"
mv "${APP_DEST}.new" "$APP_DEST"
xattr -dr com.apple.quarantine "$APP_DEST" 2>/dev/null || true

echo "Launching T3 Code (Nightly) ${VERSION}..."
open "$APP_DEST"
echo "Done! Installed local build ${VERSION}."
