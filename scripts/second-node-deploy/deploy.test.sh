#!/bin/bash
# Tests the deploy script's rollback against a throwaway repository, with a
# stand-in for docker. Run: bash scripts/second-node-deploy/deploy.test.sh
set -euo pipefail

script=$(cd "$(dirname "$0")" && pwd)/deploy.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# "compose up" records the version it started; a version of "broken" is unhealthy.
mkdir "$tmp/bin"
cat > "$tmp/bin/docker" <<'STUB'
#!/bin/bash
case "$1 ${2:-}" in
  "compose up") cat config/version > "$FAKE/running"; pwd > "$FAKE/dir"; cat .env > "$FAKE/env" 2>/dev/null || true ;;
  compose\ *) : ;;
  "ps -a") echo running ;;
  inspect\ *)
    case "$3" in
      *State.Status*) if [ "$(cat "$FAKE/running")" = broken ]; then echo "restarting 0 healthy"; else echo "running 0 healthy"; fi ;;
      *) echo 0 ;;
    esac ;;
esac
STUB
chmod +x "$tmp/bin/docker"

check() { [ "$2" = "$3" ] || { echo "FAIL: $1: expected '$3', got '$2'"; exit 1; }; echo "ok: $1"; }

# $1 service, $2 image in the first commit
setup() {
  rm -rf "$tmp/origin" "$tmp/repo" "$tmp/state" "$tmp/fake"
  mkdir -p "$tmp/state" "$tmp/fake" "$tmp/textfile"
  git init -q -b main "$tmp/origin"
  mkdir -p "$tmp/origin/services/$1/config"
  printf 'services:\n  app:\n    image: %s\n' "$2" > "$tmp/origin/services/$1/compose.yml"
  [ "$1" != hub ] || echo x > "$tmp/origin/services/$1/app.js"
  echo good > "$tmp/origin/services/$1/config/version"
  echo '*.env' > "$tmp/origin/.gitignore"
  git -C "$tmp/origin" add -A && git -C "$tmp/origin" commit -qm one
  git clone -q "$tmp/origin" "$tmp/repo"
  echo SECRET=1 > "$tmp/repo/services/$1/.env"
  git -C "$tmp/repo" rev-parse HEAD > "$tmp/state/$1.sha"
  git -C "$tmp/repo" rev-parse HEAD > "$tmp/first"
}

# $1 service, $2 version, $3 image
change() {
  echo "$2" > "$tmp/origin/services/$1/config/version"
  printf 'services:\n  app:\n    image: %s\n' "$3" > "$tmp/origin/services/$1/compose.yml"
  git -C "$tmp/origin" commit -qam "$2 $3"
}

run() {
  FAKE="$tmp/fake" PATH="$tmp/bin:$PATH" REPO_DIR="$tmp/repo" STATE_DIR="$tmp/state" TEXTFILE_DIR="$tmp/textfile" \
    HOMELAB_NODE=mac HEALTH_TRIES=3 HEALTH_WAIT=0 bash "$script" > "$tmp/log" 2>&1 && echo 0 || echo 1
}

# Only the service under test deploys: the others record a baseline and stop.
setup hub app:1
change hub broken app:2
check "a broken deploy reports failure" "$(run)" 1
check "the old version is running again" "$(cat "$tmp/fake/running")" good
check "from the rollback copy" "$(cat "$tmp/fake/dir")" "$tmp/state/rollback/hub/services/hub"
check "with its settings file" "$(cat "$tmp/fake/env")" SECRET=1
check "the last good commit is kept" "$(cat "$tmp/state/hub.sha")" "$(cat "$tmp/first")"
check "the live checkout stays clean" "$(git -C "$tmp/repo" status --porcelain)" ""
rm "$tmp/fake/running"
check "the bad commit is not retried" "$(run)" 1
check "nothing was started" "$(ls "$tmp/fake/running" 2>/dev/null || echo none)" none
change hub fixed app:3
check "a fix deploys" "$(run)" 0
check "the new version is running" "$(cat "$tmp/fake/running")" fixed
check "the rollback copy is gone" "$(ls "$tmp/state/rollback")" ""

setup grafana app:1
change grafana broken app:2
check "a broken upgrade of a service with data fails" "$(run)" 1
check "and is not rolled back" "$(cat "$tmp/fake/running")" broken

setup grafana app:1
change grafana broken app:1
check "a broken config change fails" "$(run)" 1
check "and is rolled back" "$(cat "$tmp/fake/running")" good
