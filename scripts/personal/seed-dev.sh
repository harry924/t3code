#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LIVE_DIR="$HOME/.t3/userdata"
DEV_DIR="${T3_DEV_HOME:-$HOME/.t3/dev}"

mkdir -p "$DEV_DIR/secrets" "$DEV_DIR/providers/antigravity"

echo "Copying settings.json and provider/Vertex secrets into $DEV_DIR..."
cp "$LIVE_DIR/settings.json" "$DEV_DIR/settings.json"

# Copy only provider/prompt-suggestion secrets (never cloud relay / dpop / live identity keys).
for f in "$LIVE_DIR"/secrets/prompt-suggestions-*.bin "$LIVE_DIR"/secrets/provider-config-*.bin; do
  [[ -e "$f" ]] && cp "$f" "$DEV_DIR/secrets/"
done

echo "Copying Antigravity auth profiles (excluding large brain/logs/cache dirs)..."
rsync -a \
  --exclude='brain/' \
  --exclude='logs/' \
  --exclude='cache/' \
  --exclude='*.log' \
  "$LIVE_DIR/providers/antigravity/" \
  "$DEV_DIR/providers/antigravity/"

if lsof -i :13773 >/dev/null 2>&1; then
  echo ""
  echo "Settings, Vertex AI key, and Antigravity auth are seeded into $DEV_DIR!"
  echo "Note: A dev server is currently running on port 13773, so statev2.sqlite was skipped."
  echo "Press Ctrl+C in your dev server terminal, re-run this script if you also want recent threads, then restart dev-runner."
else
  echo "Seeding pruned snapshot of recent projects & threads into $DEV_DIR/statev2.sqlite..."
  (cd "$REPO_ROOT" && node apps/server/scripts/migrate-dev-db.ts --base-dir "$DEV_DIR")
  if [[ -f "$DEV_DIR/userdata/statev2.sqlite" ]]; then
    rm -f "$DEV_DIR/statev2.sqlite-shm" "$DEV_DIR/statev2.sqlite-wal"
    mv "$DEV_DIR/userdata/statev2.sqlite" "$DEV_DIR/statev2.sqlite"
    rmdir "$DEV_DIR/userdata" 2>/dev/null || true
  fi
  echo ""
  echo "Done! Start the hot-reload dev server with:"
  echo "  cd \"$REPO_ROOT\" && PATH=\"\$PWD/node_modules/.bin:\$PATH\" node scripts/dev-runner.ts dev"
  echo "Or launch the hot-reload Electron desktop window with:"
  echo "  cd \"$REPO_ROOT\" && PATH=\"\$PWD/node_modules/.bin:\$PATH\" node scripts/dev-runner.ts dev:desktop"
fi
