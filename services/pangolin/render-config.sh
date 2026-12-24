#!/usr/bin/env bash
# Renders this directory's config templates into Pangolin's runtime config
# directory, filling in the domain, email and (stage 2) the CrowdSec bouncer
# key from .env. Safe to run again. Run it before `docker compose up`, and
# again after changing anything under config/ or in .env.
#
#   ./render-config.sh              stage 1: Pangolin, Gerbil, Traefik
#   ./render-config.sh --crowdsec   stage 2: adds the CrowdSec bouncer
#
# The rendered files hold the bouncer key, so they stay on the VPS and never
# go back into Git. See README.md.
set -euo pipefail

SERVICE_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
DATA_DIR=${DATA_DIR:-/DATA/AppData/pangolin}
ENV_FILE=${ENV_FILE:-$SERVICE_DIR/.env}
MODE=base

case ${1:-} in
  "") ;;
  --crowdsec) MODE=crowdsec ;;
  *)
    echo "Usage: $0 [--crowdsec]" >&2
    exit 2
    ;;
esac

if [ ! -f "$ENV_FILE" ]; then
  echo "No $ENV_FILE. Copy .env.example and fill it in." >&2
  exit 1
fi
# shellcheck disable=SC1090
set -a && . "$ENV_FILE" && set +a

# The values go into sed expressions and YAML, so only accept plain ones.
require() {
  local name=$1 pattern=$2
  local value=${!name:-}
  if [ -z "$value" ]; then
    echo "$name is not set in $ENV_FILE" >&2
    exit 1
  fi
  if ! [[ $value =~ $pattern ]]; then
    echo "$name has characters this script won't put in a config file" >&2
    exit 1
  fi
}
require BASE_DOMAIN '^[a-z0-9.-]+$'
require DASHBOARD_DOMAIN '^[a-z0-9.-]+$'
require LETSENCRYPT_EMAIL '^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$'
# Not put into any file here, but without them there is no country database, and
# Pangolin won't start with a config that points at a missing one.
require MAXMIND_ACCOUNT_ID '^[0-9]+$'
require MAXMIND_LICENSE_KEY '^[A-Za-z0-9_]+$'
if [ "$MODE" = crowdsec ]; then
  require CROWDSEC_BOUNCER_KEY '^[A-Za-z0-9+/=_-]+$'
fi
case $DASHBOARD_DOMAIN in
  *."$BASE_DOMAIN" | "$BASE_DOMAIN") ;;
  *)
    echo "DASHBOARD_DOMAIN must be under BASE_DOMAIN" >&2
    exit 1
    ;;
esac

render() {
  local src=$1 dest=$2
  sed \
    -e "s|__BASE_DOMAIN__|$BASE_DOMAIN|g" \
    -e "s|__DASHBOARD_DOMAIN__|$DASHBOARD_DOMAIN|g" \
    -e "s|__LETSENCRYPT_EMAIL__|$LETSENCRYPT_EMAIL|g" \
    -e "s|__CROWDSEC_BOUNCER_KEY__|${CROWDSEC_BOUNCER_KEY:-}|g" \
    "$src" > "$dest.tmp"
  chmod 600 "$dest.tmp"
  mv "$dest.tmp" "$dest"
}

umask 077
mkdir -p "$DATA_DIR/config/traefik/logs" "$DATA_DIR/config/letsencrypt"

render "$SERVICE_DIR/config/config.yml.tpl" "$DATA_DIR/config/config.yml"

if [ "$MODE" = crowdsec ]; then
  render "$SERVICE_DIR/config/traefik/traefik_config.crowdsec.yml.tpl" \
    "$DATA_DIR/config/traefik/traefik_config.yml"
  render "$SERVICE_DIR/config/traefik/dynamic_config.crowdsec.yml.tpl" \
    "$DATA_DIR/config/traefik/dynamic_config.yml"
  # CrowdSec writes its own files into this directory on first start. Seed only
  # ours, and never overwrite what's there.
  mkdir -p "$DATA_DIR/config/crowdsec/acquis.d" "$DATA_DIR/config/crowdsec/db"
  seed() { [ -e "$2" ] || cp "$1" "$2"; }
  # Ours too, so it follows Git (CrowdSec reads it at start).
  cp "$SERVICE_DIR/config/crowdsec/profiles.yaml" "$DATA_DIR/config/crowdsec/profiles.yaml"
  for f in "$SERVICE_DIR"/config/crowdsec/acquis.d/*.yaml; do
    seed "$f" "$DATA_DIR/config/crowdsec/acquis.d/$(basename "$f")"
  done
  # Our own scenarios. Unlike the seeded files above, these are ours, so they
  # are kept in step with Git on every run.
  # CrowdSec's container creates this folder as root, so fall back to sudo.
  for f in "$SERVICE_DIR"/config/crowdsec/scenarios/*.yaml; do
    dest="$DATA_DIR/config/crowdsec/scenarios/$(basename "$f")"
    cp "$f" "$dest" 2>/dev/null || sudo -n cp "$f" "$dest"
  done
else
  render "$SERVICE_DIR/config/traefik/traefik_config.yml.tpl" \
    "$DATA_DIR/config/traefik/traefik_config.yml"
  render "$SERVICE_DIR/config/traefik/dynamic_config.yml.tpl" \
    "$DATA_DIR/config/traefik/dynamic_config.yml"
fi

echo "Rendered $MODE config into $DATA_DIR/config"
