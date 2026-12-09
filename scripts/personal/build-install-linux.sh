#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
T3_HOME="${T3CODE_HOME:-$HOME/.t3}"
RUNTIME_DIR="$T3_HOME/runtime"
VERSIONS_DIR="$RUNTIME_DIR/versions"
SERVICE_STATE="$RUNTIME_DIR/service-state.json"
BIN_SHIM="${T3_BIN_SHIM:-$HOME/.local/bin/t3}"
SERVICE_UNIT="$HOME/.config/systemd/user/t3code.service"

if [[ -f "$HOME/.config/vite-plus/env" ]]; then
  # shellcheck source=/dev/null
  . "$HOME/.config/vite-plus/env"
fi

cd "$REPO_ROOT"

BASE_VERSION="$(node -p "const v = require('./apps/desktop/package.json').version.replace(/[-+].*$/, ''); const [maj, min, pat] = v.split('.').map(Number); [maj, min, pat + 1].join('.')")"
DATE_STR="$(date -u +%Y%m%d)"
SEQ_STR="$((10#$(date -u +%H%M%S)))"
VERSION="${T3_LOCAL_BUILD_VERSION:-${BASE_VERSION}-nightly.${DATE_STR}.${SEQ_STR}}"

echo "Building local Linux x64 T3 Code server: ${VERSION}"

TMP_DIR="$(mktemp -d)"
ORIG_SERVER_PKG="$TMP_DIR/apps-server-package.json"
cp apps/server/package.json "$ORIG_SERVER_PKG"

cleanup() {
  cp "$ORIG_SERVER_PKG" "$REPO_ROOT/apps/server/package.json" 2>/dev/null || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM

# Stamp apps/server/package.json temporarily so the compiled CLI reports the new version.
BUILD_VERSION="$VERSION" node -e '
  const fs = require("node:fs");
  const p = "apps/server/package.json";
  const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
  pkg.version = process.env.BUILD_VERSION;
  fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + "\n");
'

vp run --filter @t3tools/web --filter t3 build

# Reuse existing compiled resource-monitor binary when Rust is not installed locally.
MONITOR_DEST="apps/server/dist/resource-monitor/t3-resource-monitor"
mkdir -p "$(dirname "$MONITOR_DEST")"
if [[ -f "native/resource-monitor/target/x86_64-unknown-linux-gnu/release/t3-resource-monitor" ]]; then
  cp "native/resource-monitor/target/x86_64-unknown-linux-gnu/release/t3-resource-monitor" "$MONITOR_DEST"
else
  ACTIVE_VER=""
  if [[ -f "$SERVICE_STATE" ]]; then
    ACTIVE_VER="$(node -p "try { require('$SERVICE_STATE').activeVersion || '' } catch { '' }")"
  fi
  EXISTING_MONITOR=""
  if [[ -n "$ACTIVE_VER" && -f "$VERSIONS_DIR/$ACTIVE_VER/resource-monitor/t3-resource-monitor" ]]; then
    EXISTING_MONITOR="$VERSIONS_DIR/$ACTIVE_VER/resource-monitor/t3-resource-monitor"
  else
    EXISTING_MONITOR="$(find "$VERSIONS_DIR" -maxdepth 3 -name t3-resource-monitor -type f 2>/dev/null | head -n 1 || true)"
  fi
  if [[ -n "$EXISTING_MONITOR" ]]; then
    cp "$EXISTING_MONITOR" "$MONITOR_DEST"
  elif command -v cargo >/dev/null 2>&1; then
    cargo build --locked --release --target x86_64-unknown-linux-gnu --manifest-path native/resource-monitor/Cargo.toml
    cp "native/resource-monitor/target/x86_64-unknown-linux-gnu/release/t3-resource-monitor" "$MONITOR_DEST"
  else
    echo "Warning: no cached t3-resource-monitor found and cargo is not installed; continuing without it." >&2
  fi
fi

vp exec node apps/server/scripts/cli.ts build-exe
vp exec node scripts/build-cli-archive.ts \
  --platform linux \
  --arch x64 \
  --version "$VERSION" \
  --output-dir "$TMP_DIR/release-linux"

# Unstamp now: restarting t3code.service below can kill this script (it often runs inside T3 Code)
# before the EXIT trap fires, which left the version bump behind and blocked the next update.
cp "$ORIG_SERVER_PKG" apps/server/package.json

ARCHIVE_PATH="$(find "$TMP_DIR/release-linux" -maxdepth 1 -name '*.tar.gz' | head -n 1)"
if [[ -z "$ARCHIVE_PATH" ]]; then
  echo "Error: CLI archive was not produced." >&2
  exit 1
fi

STAGE_DIR="$TMP_DIR/extracted"
mkdir -p "$STAGE_DIR"
tar -xzf "$ARCHIVE_PATH" -C "$STAGE_DIR"

T3_BIN="$(find "$STAGE_DIR" -maxdepth 3 -type f -name 't3' | head -n 1)"
if [[ -z "$T3_BIN" ]]; then
  echo "Error: extracted archive did not contain 't3' binary." >&2
  exit 1
fi
ROOT_DIR="$(dirname "$T3_BIN")"

TARGET_DIR="$VERSIONS_DIR/$VERSION"
mkdir -p "$VERSIONS_DIR" "$(dirname "$BIN_SHIM")"
rm -rf "${TARGET_DIR}.new" "$TARGET_DIR"
cp -a "$ROOT_DIR" "${TARGET_DIR}.new"
printf "%s\n" "$VERSION" > "${TARGET_DIR}.new/.install-complete"
mv "${TARGET_DIR}.new" "$TARGET_DIR"

# Update CLI shim
cat > "$BIN_SHIM" <<EOF
#!/bin/sh
exec '${TARGET_DIR}/t3' "\$@"
EOF
chmod 755 "$BIN_SHIM"

# Update service-state.json
VERSION="$VERSION" SERVICE_STATE="$SERVICE_STATE" node -e '
  const fs = require("node:fs");
  const p = process.env.SERVICE_STATE;
  let state = { protocol: 4, activeVersion: process.env.VERSION };
  try {
    state = { ...JSON.parse(fs.readFileSync(p, "utf8")), activeVersion: process.env.VERSION };
  } catch {}
  fs.writeFileSync(p, JSON.stringify(state, null, 2) + "\n");
'

git -C "$REPO_ROOT" rev-parse HEAD > "$T3_HOME/personal-build-commit"

# Update systemd user service ExecStart and restart
if [[ -f "$SERVICE_UNIT" ]]; then
  TARGET_BIN="${TARGET_DIR}/t3" SERVICE_UNIT="$SERVICE_UNIT" node -e '
    const fs = require("node:fs");
    const p = process.env.SERVICE_UNIT;
    const text = fs.readFileSync(p, "utf8");
    const updated = text.replace(
      /^ExecStart=.*$/m,
      `ExecStart=${process.env.TARGET_BIN} __service-launcher`,
    );
    fs.writeFileSync(p, updated);
  '
  systemctl --user daemon-reload
  systemctl --user reset-failed t3code.service 2>/dev/null || true
  systemctl --user restart t3code.service
  echo "Restarted t3code.service -> ${VERSION}"
fi

echo "Installed local build:"
"$BIN_SHIM" --version
