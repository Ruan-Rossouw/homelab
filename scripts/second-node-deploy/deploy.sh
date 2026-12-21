#!/bin/bash
# Auto-deploy: polls origin/main and redeploys only the services this machine
# runs. Both machines share this script. HOMELAB_NODE, set in each machine's
# systemd unit, picks the service list. See docs/second-node.md, "Auto-Deploy".
#
# DRY_RUN=1 prints what would happen and changes nothing but Git's record of
# origin/main.
set -euo pipefail

REPO_DIR=${REPO_DIR:-/DATA/Infrastructure/homelab}
STATE_DIR=${STATE_DIR:-/DATA/Infrastructure/homelab-deploy}
TEXTFILE_DIR=${TEXTFILE_DIR:-/DATA/Infrastructure/node-exporter/textfile_collector}
HEALTH_TRIES=${HEALTH_TRIES:-24} # checks, 5 seconds apart
HEALTH_WAIT=${HEALTH_WAIT:-5}
DRY_RUN=${DRY_RUN:-0}

log() { echo "$*"; }

# Only the listed services ever deploy on a machine. A change to any other
# service is ignored.
select_node() {
  local node=${HOMELAB_NODE:-}
  # The second node's unit was installed before HOMELAB_NODE existed. Remove
  # this fallback once that unit has been reinstalled.
  if [ -z "$node" ] && [ "$(uname -n)" = home-lab-mac ]; then
    node=mac
  fi
  case $node in
    mac) SERVICES=(node-exporter cadvisor prometheus grafana uptime-kuma home-assistant music-assistant hub vaultwarden caddy adguard) ;;
    dell)
      # Decypharr comes first among the media services: the others mount its
      # folder. AdGuard goes last: a failure there affects everything else.
      SERVICES=(node-exporter cadvisor portainer backrest tailscale
        decypharr byparr prowlarr sonarr radarr sonarr-1080p radarr-1080p jellyfin combined-library seerr trailarr prefetcharr sftpgo docker-guard adguard)
      ;;
    "")
      log "HOMELAB_NODE is not set. Set it to mac or dell in homelab-deploy.service" >&2
      return 1
      ;;
    *)
      log "Unknown HOMELAB_NODE: $node (expected mac or dell)" >&2
      return 1
      ;;
  esac
  NODE=$node
}

# Seconds to hold a change after it merges. AdGuard waits a day on the second
# node so the Dell runs a new version first, and a bad release can't break DNS
# on both.
delay_for() {
  case $NODE/$1 in
    mac/adguard) echo 86400 ;;
    *) echo 0 ;;
  esac
}

# The files that count as a change to a service. Sets SVC_PATHS.
paths_for() {
  SVC_PATHS=("services/$1/compose.yml" "services/$1/config")
  case $1 in
    caddy)
      SVC_PATHS+=("services/$1/Dockerfile")
      ;;
    hub)
      # Built from source, and reuses the wall-panel card from Home Assistant.
      SVC_PATHS=("services/hub" "services/home-assistant/custom-cards/src")
      ;;
    docker-guard)
      SVC_PATHS+=("services/hub/guard")
      ;;
    home-assistant)
      SVC_PATHS+=("services/$1/deploy-hook.sh" "services/$1/custom-cards"
        "services/$1/packages" "services/$1/printer-keepalive")
      ;;
  esac
}

write_status() {
  if [ "$DRY_RUN" = 1 ]; then return 0; fi
  local tmp="$TEXTFILE_DIR/homelab_deploy.prom.tmp"
  {
    echo "# HELP homelab_deploy_failed Whether the most recent auto-deploy run failed (1) or succeeded (0)"
    echo "# TYPE homelab_deploy_failed gauge"
    echo "homelab_deploy_failed $1"
  } > "$tmp"
  chmod 644 "$tmp"
  mv "$tmp" "$TEXTFILE_DIR/homelab_deploy.prom"
}

# Prints why a service must be left alone, or nothing if it can be deployed.
# Every service restarts itself unless stopped, so "exited" means someone
# stopped it. The .deploying file marks an unfinished deploy, which explains a
# missing container and must be retried.
stopped_by_hand() {
  local state
  state=$(docker ps -a --filter "name=^$1\$" --format '{{.State}}') || return 1
  case $state in
    exited | paused) echo "its container is $state" ;;
    "") [ -e "$STATE_DIR/$1.deploying" ] || echo "it has no container" ;;
  esac
}

# Runs inside the new image, with the service's own mounts, before the running
# container is touched.
check_config() {
  case $1 in
    caddy)
      docker compose run --build --rm --no-deps -T --entrypoint caddy caddy \
        validate --adapter caddyfile --config /etc/caddy/Caddyfile
      ;;
    prometheus)
      docker compose run --rm --no-deps -T --entrypoint promtool prometheus \
        check config /etc/prometheus/prometheus.yml
      ;;
  esac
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

# The caller tests the result, which turns "set -e" off in here, so every step
# needs its own "|| return 1".
deploy() {
  local svc=$1 old=$2 new=$3 args=(up -d) hook="services/$1/deploy-hook.sh"
  # A service built from source is rebuilt on every change to its paths.
  if grep -q '^    build:' "services/$svc/compose.yml"; then args+=(--build); fi

  # Files that only the hook copies don't need the container touched.
  if [ ! -f "$hook" ] || ! git diff --quiet "$old" "$new" -- "services/$svc/compose.yml" "services/$svc/config"; then
    # A changed config file doesn't recreate the container by itself.
    git diff --quiet "$old" "$new" -- "services/$svc/config" || args+=(--force-recreate)
    if [ "$DRY_RUN" = 1 ]; then
      case $svc in caddy | prometheus) log "  would check its config first" ;; esac
      log "  would run: docker compose ${args[*]}"
    else
      (
        cd "services/$svc" || exit 1
        docker compose pull --quiet --ignore-buildable || exit 1
        check_config "$svc" || { log "$svc: config check failed, left the running container alone"; exit 1; }
        touch "$STATE_DIR/$svc.deploying" || exit 1
        docker compose "${args[@]}"
      ) || return 1
      wait_healthy "$svc" || return 1
    fi
  fi

  if [ -f "$hook" ]; then
    if [ "$DRY_RUN" = 1 ]; then
      log "  would run: $hook"
    else
      sh "$hook" || { log "$svc: deploy-hook.sh failed"; return 1; }
    fi
  fi
}

main() {
  local failed=0 target=HEAD svc old new age reason
  select_node
  cd "$REPO_DIR"

  if [ "$(git branch --show-current)" != main ]; then
    log "Repo is not on main, waiting"
    return 0
  fi
  git fetch --quiet origin main
  if [ "$DRY_RUN" = 1 ]; then
    log "Dry run for $NODE: ${SERVICES[*]}"
    target=origin/main
  else
    mkdir -p "$STATE_DIR"
    if ! git merge --quiet --ff-only origin/main; then
      log "Can't fast-forward main, needs manual attention"
      write_status 1
      return 1
    fi
  fi

  for svc in "${SERVICES[@]}"; do
    paths_for "$svc"
    new=$(git log -1 --format=%H "$target" -- "${SVC_PATHS[@]}")
    if [ ! -s "$STATE_DIR/$svc.sha" ]; then
      if [ "$DRY_RUN" = 1 ]; then
        log "First run for $svc: would record $new, deploy nothing"
        continue
      fi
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

    if ! reason=$(stopped_by_hand "$svc"); then
      log "Can't read the state of $svc from Docker, will retry next run"
      failed=1
      continue
    fi
    if [ -n "$reason" ]; then
      log "Skipping $svc: $reason, so it looks stopped by hand. Start it to deploy the change"
      # Keep alerting if an earlier deploy is what left it down.
      [ ! -e "$STATE_DIR/$svc.deploying" ] || failed=1
      continue
    fi

    if [ "$DRY_RUN" = 1 ]; then
      log "Would deploy $svc: $old -> $new"
      deploy "$svc" "$old" "$new"
      continue
    fi
    log "Deploying $svc"
    if deploy "$svc" "$old" "$new"; then
      echo "$new" > "$STATE_DIR/$svc.sha"
      rm -f "$STATE_DIR/$svc.deploying"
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
