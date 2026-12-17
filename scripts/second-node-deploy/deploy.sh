#!/bin/bash
# Auto-deploy for the second node: polls origin/main and redeploys only the
# services this machine runs. See docs/second-node.md, "Auto-Deploy".
set -euo pipefail

REPO_DIR=${REPO_DIR:-/DATA/Infrastructure/homelab}
STATE_DIR=${STATE_DIR:-/DATA/Infrastructure/homelab-deploy}
TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
HEALTH_TRIES=${HEALTH_TRIES:-24} # checks, 5 seconds apart
HEALTH_WAIT=${HEALTH_WAIT:-5}

# Only these ever deploy here. A change to any other service is ignored.
SERVICES=(node-exporter cadvisor uptime-kuma adguard)

# Seconds to hold a change after it merges. AdGuard waits a day so the Dell
# runs a new version first, and a bad release can't break DNS on both.
delay_for() {
  case $1 in
    adguard) echo 86400 ;;
    *) echo 0 ;;
  esac
}

log() { echo "$*"; }

write_status() {
  local tmp="$TEXTFILE_DIR/homelab_deploy.prom.tmp"
  {
    echo "# HELP homelab_deploy_failed Whether the most recent auto-deploy run failed (1) or succeeded (0)"
    echo "# TYPE homelab_deploy_failed gauge"
    echo "homelab_deploy_failed $1"
  } > "$tmp"
  chmod 644 "$tmp"
  mv "$tmp" "$TEXTFILE_DIR/homelab_deploy.prom"
}

# Healthy means: running, no restarts since the deploy, and passing its health check if it
# has one. Needs two good checks in a row, to catch an early crash.
wait_healthy() {
  local state base good=0
  base=$(docker inspect -f '{{.RestartCount}}' "$1" 2>/dev/null) || base=missing
  for ((i = 0; i < HEALTH_TRIES; i++)); do
    sleep "$HEALTH_WAIT"
    state=$(docker inspect -f '{{.State.Status}} {{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{else}}healthy{{end}}' "$1" 2>/dev/null) || state=missing
    if [ "$state" = "running $base healthy" ]; then good=$((good + 1)); else good=0; fi
    [ "$good" -ge 2 ] && return 0
  done
  log "$1 is not healthy: $state"
  return 1
}

deploy() {
  local svc=$1 old=$2 new=$3 args=(up -d)
  # A changed config file doesn't recreate the container by itself.
  git diff --quiet "$old" "$new" -- "services/$svc/config" || args+=(--force-recreate)
  (cd "services/$svc" && docker compose pull --quiet && docker compose "${args[@]}") && wait_healthy "$svc"
}

main() {
  local failed=0 svc old new age
  mkdir -p "$STATE_DIR"
  cd "$REPO_DIR"

  if [ "$(git branch --show-current)" != main ]; then
    log "Repo is not on main, waiting"
    return 0
  fi
  git fetch --quiet origin main
  if ! git merge --quiet --ff-only origin/main; then
    log "Can't fast-forward main, needs manual attention"
    write_status 1
    return 1
  fi

  for svc in "${SERVICES[@]}"; do
    new=$(git log -1 --format=%H -- "services/$svc/compose.yml" "services/$svc/config")
    if [ ! -s "$STATE_DIR/$svc.sha" ]; then
      echo "$new" > "$STATE_DIR/$svc.sha"
      log "First run for $svc: recorded $new, deployed nothing"
      continue
    fi
    old=$(cat "$STATE_DIR/$svc.sha")
    [ "$old" = "$new" ] && continue

    age=$(($(date +%s) - $(git log -1 --format=%ct "$new")))
    if [ "$age" -lt "$(delay_for "$svc")" ]; then
      log "Holding $svc: changed $((age / 3600))h ago"
      continue
    fi

    log "Deploying $svc"
    if deploy "$svc" "$old" "$new"; then
      echo "$new" > "$STATE_DIR/$svc.sha"
      log "Deployed $svc at $new"
    else
      log "FAILED to deploy $svc, will retry next run"
      failed=1
    fi
  done

  write_status "$failed"
  return "$failed"
}

main
