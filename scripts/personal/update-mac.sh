#!/usr/bin/env bash
set -euo pipefail

REPO="${T3_PERSONAL_REPO:-harry924/t3code}"
TAG="${T3_PERSONAL_TAG:-}"

if ! command -v curl >/dev/null 2>&1; then
  echo "Error: curl is required." >&2
  exit 1
fi

RELEASE_JSON="$(curl -fsSL -H "Accept: application/vnd.github+json" "https://api.github.com/repos/${REPO}/releases?per_page=20")"

read -r RESOLVED_TAG DMG_URL <<<"$(
  RELEASE_JSON="$RELEASE_JSON" python3 - "$TAG" <<'PY'
import json, os, re, sys

requested_tag = sys.argv[1]
releases = json.loads(os.environ["RELEASE_JSON"])
nightly_re = re.compile(r"^v\d+\.\d+\.\d+-nightly\.\d{8}\.\d+$")

chosen = None
for rel in releases:
    if rel.get("draft"):
        continue
    tag = rel.get("tag_name", "")
    if requested_tag:
        if tag == requested_tag:
            chosen = rel
            break
    elif nightly_re.match(tag):
        chosen = rel
        break

if not chosen:
    sys.exit(1)

dmg_url = ""
for asset in chosen.get("assets", []):
    name = asset.get("name", "")
    if name.endswith("-arm64.dmg") or name.endswith(".dmg"):
        dmg_url = asset.get("browser_download_url", "")
        if name.endswith("-arm64.dmg"):
            break

if not dmg_url:
    sys.exit(2)

print(chosen["tag_name"], dmg_url)
PY
)" || {
  echo "Error: could not find a personal nightly arm64 DMG release in ${REPO}." >&2
  exit 1
}

TMP_DIR="$(mktemp -d)"
MOUNT_POINT=""
cleanup() {
  if [[ -n "$MOUNT_POINT" ]] && [[ -d "$MOUNT_POINT" ]]; then
    hdiutil detach "$MOUNT_POINT" -quiet || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

DMG_PATH="$TMP_DIR/t3code.dmg"
echo "Downloading ${RESOLVED_TAG} from ${REPO}..."
curl -fL --progress-bar "$DMG_URL" -o "$DMG_PATH"

echo "Mounting DMG..."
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
  echo "Quitting running ${APP_PROC}..."
  osascript -e "tell application \"${APP_PROC}\" to quit" || true
  sleep 2
fi

echo "Installing to ${APP_DEST}..."
rm -rf "$APP_DEST"
ditto "$APP_SRC" "$APP_DEST"
xattr -cr "$APP_DEST"

echo "Installed ${APP_DEST} (${RESOLVED_TAG}) successfully!"
open "$APP_DEST"
