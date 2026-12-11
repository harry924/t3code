#!/usr/bin/env bash
# One-click update for the personal setup: syncs the `personal` branch between this machine,
# the other machine and GitHub, merges pingdotgg/t3code:main, then rebuilds and installs T3 Code
# on both machines. Works from either the Mac or the Mini PC.
#
#   --no-upstream   sync the machines and GitHub only; don't merge pingdotgg/t3code:main
#   --force         rebuild even when a machine already runs the current commit
set -euo pipefail

MAC_HOST="${T3_MAC_HOST:-mac-tunnel}"
MAC_REPO="${T3_MAC_REPO:-/Users/harryxia/Projects/personal-projects/t3code}"
MINIPC_HOST="${T3_MINIPC_HOST:-minipc}"
MINIPC_REPO="${T3_MINIPC_REPO:-/home/harry924/t3code}"
BRANCH="personal"
BUILT_MARKER='$HOME/.t3/personal-build-commit'

SYNC_UPSTREAM=1
FORCE=0
for arg in "$@"; do
  case "$arg" in
    --no-upstream) SYNC_UPSTREAM=0 ;;
    --force) FORCE=1 ;;
    -h | --help)
      sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

case "$(uname -s)" in
  Darwin)
    SELF_NAME="Mac" SELF_REPO="$MAC_REPO" SELF_BUILD="build-install-mac.sh"
    OTHER_NAME="Mini PC" OTHER_HOST="$MINIPC_HOST" OTHER_REPO="$MINIPC_REPO" OTHER_BUILD="build-install-linux.sh"
    ;;
  Linux)
    SELF_NAME="Mini PC" SELF_REPO="$MINIPC_REPO" SELF_BUILD="build-install-linux.sh"
    OTHER_NAME="Mac" OTHER_HOST="$MAC_HOST" OTHER_REPO="$MAC_REPO" OTHER_BUILD="build-install-mac.sh"
    ;;
  *)
    echo "Unsupported OS: $(uname -s)" >&2
    exit 1
    ;;
esac

if [[ -f "$HOME/.config/vite-plus/env" ]]; then
  # shellcheck source=/dev/null
  . "$HOME/.config/vite-plus/env"
fi

step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die() {
  printf '\n\033[1;31mStopped:\033[0m %s\n' "$*" >&2
  exit 1
}

# Always work in the main checkout, even when the button runs from a worktree thread.
cd "$SELF_REPO"

# Runs a snippet in the other machine's checkout through a login shell, so vp/node are on PATH.
on_other() {
  ssh -o BatchMode=yes -o ConnectTimeout=20 "$OTHER_HOST" 'exec "$SHELL" -l -s' <<EOF
set -e
[ -f "\$HOME/.config/vite-plus/env" ] && . "\$HOME/.config/vite-plus/env"
cd $(printf '%q' "$OTHER_REPO")
$1
EOF
}

PREFLIGHT='
# A Linux build stamps the nightly version into this file; if it was killed mid-build, undo just that.
STAMPED=apps/server/package.json
if [ "$(git diff --numstat -- "$STAMPED")" = "$(printf "1\t1\t%s" "$STAMPED")" ] &&
  git diff -- "$STAMPED" | grep -q "^+  \"version\": \".*-nightly\."; then
  git checkout -- "$STAMPED" && echo "Undid a leftover build version stamp in $STAMPED."
fi
# The desktop build regenerates this; upstream sometimes commits it stale. The next build rewrites it.
git checkout -- apps/desktop/src/preview/AnnotationStyles.generated.ts
if [ "$(git rev-parse --abbrev-ref HEAD)" != "'"$BRANCH"'" ]; then
  echo "not on the '"$BRANCH"' branch"; exit 3
fi
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "uncommitted changes:"; git status --short --untracked-files=no; exit 3
fi'

# Publish this machine's commits and take everyone else's. A merge conflict is left for a person.
SYNC='
git fetch -q origin
if ! git pull -q --no-rebase --no-edit origin '"$BRANCH"'; then
  git merge --abort 2>/dev/null || true
  echo "pulling origin/'"$BRANCH"' conflicts with local commits"; exit 3
fi
# Skip a no-op push: over ssh the Mac keychain is locked, so it has no GitHub credentials.
if [ -n "$(git rev-list origin/'"$BRANCH"'..HEAD)" ]; then
  git push -q origin HEAD:'"$BRANCH"'
fi
git log --oneline -1'

step "Checking both checkouts are clean"
(eval "$PREFLIGHT") || die "$SELF_NAME checkout ($SELF_REPO) isn't ready. Commit or stash first."
on_other "$PREFLIGHT" || die "$OTHER_NAME checkout ($OTHER_REPO) isn't ready (or unreachable over ssh '$OTHER_HOST'). Commit or stash first."

step "Syncing $OTHER_NAME ⇄ GitHub"
on_other "$SYNC" || die "Couldn't sync the $OTHER_NAME checkout with GitHub."

step "Syncing $SELF_NAME ⇄ GitHub"
(eval "$SYNC") || die "Couldn't sync the $SELF_NAME checkout with GitHub."

if [[ "$SYNC_UPSTREAM" == 1 ]]; then
  step "Merging pingdotgg/t3code:main"
  git fetch -q upstream main
  if git merge-base --is-ancestor upstream/main HEAD; then
    echo "Already up to date with upstream."
  else
    echo "$(git rev-list --count HEAD..upstream/main) new upstream commits."
    git merge -q --no-commit --no-ff upstream/main >/dev/null 2>&1 || true
    # Generated files, the lockfile and tests upstream deleted have one right answer, so take
    # upstream's and rebuild; anything else is a real conflict for a person (or an agent).
    UNRESOLVED=()
    while IFS= read -r f; do
      case "$f" in
        apps/*/src/i18n/translations/*.json | *.generated.ts | pnpm-lock.yaml)
          git checkout -q --theirs -- "$f" && git add -- "$f" ;;
        *.test.ts | *.test.tsx)
          if git cat-file -e "upstream/main:$f" 2>/dev/null; then UNRESOLVED+=("$f"); else git rm -q -- "$f"; fi ;;
        *) UNRESOLVED+=("$f") ;;
      esac
    done < <(git diff --name-only --diff-filter=U)
    if [[ ${#UNRESOLVED[@]} -gt 0 ]]; then
      git merge --abort
      die "Upstream conflicts with your personal changes in: ${UNRESOLVED[*]}. Nothing was changed; ask an agent to merge upstream/main by hand."
    fi
    vp i
    # Personal strings live on upstream's key order, so catalogs only ever differ by our own keys.
    node scripts/personal/merge-i18n-catalogs.mjs upstream/main
    vp fmt apps/web/src/i18n/translations apps/mobile/src/i18n/translations apps/desktop/src/i18n/translations >/dev/null
    git add -A apps/web/src/i18n/translations apps/mobile/src/i18n/translations apps/desktop/src/i18n/translations pnpm-lock.yaml
    git commit -q --no-verify -m "Merge upstream/main into $BRANCH [skip ci]"
    if ! vp run check >/tmp/t3-update-typecheck.log 2>&1; then
      git reset -q --hard ORIG_HEAD
      die "The upstream merge fails vp run check (types, lint or format; log: /tmp/t3-update-typecheck.log). Merge undone; ask an agent to fix it."
    fi
    git push -q origin "HEAD:$BRANCH"
    git log --oneline -1
  fi

  step "Bringing $OTHER_NAME up to date"
  on_other "git pull -q --ff-only origin $BRANCH && git log --oneline -1" ||
    die "Couldn't fast-forward the $OTHER_NAME checkout."
fi

HEAD_SHA="$(git rev-parse HEAD)"
NEEDS_BUILD="[ $FORCE = 1 ] || [ \"\$(cat $BUILT_MARKER 2>/dev/null)\" != \"\$(git rev-parse HEAD)\" ]"

# Both machines get the same version: a client that sees a different server version tries to
# "update" it from a GitHub release, which local builds don't have.
if [[ -z "$(on_other "if $NEEDS_BUILD; then echo yes; fi")" ]] && ! eval "$NEEDS_BUILD"; then
  step "Both machines already run ${HEAD_SHA:0:10}; nothing to build (use --force to rebuild)"
  exit 0
fi
VERSION="$(node -p "const [a, b, c] = require('./apps/desktop/package.json').version.replace(/[-+].*$/, '').split('.').map(Number); [a, b, c + 1].join('.')")-nightly.$(date -u +%Y%m%d).$((10#$(date -u +%H%M%S)))"

# The other machine first: installing on this machine restarts the T3 Code that may be running this script.
step "Building and installing $VERSION on $OTHER_NAME"
on_other "vp i && T3_LOCAL_BUILD_VERSION=$VERSION bash scripts/personal/$OTHER_BUILD" ||
  die "Build or install failed on $OTHER_NAME."

step "Building and installing $VERSION on $SELF_NAME"
echo "This machine's T3 Code restarts at the end, which may close this terminal."
vp i
T3_LOCAL_BUILD_VERSION="$VERSION" bash "scripts/personal/$SELF_BUILD"

step "Done: both machines are on ${HEAD_SHA:0:10}"
