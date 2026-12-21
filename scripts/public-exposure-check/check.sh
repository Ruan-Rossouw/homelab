#!/bin/bash
# Quick look at what the internet can see of the public services. Safe to run
# any time: it sends a handful of ordinary requests and one TCP port scan, and
# changes nothing. Prints PASS or FAIL per check, and exits 1 if any failed.
#
#   PUBLIC_DOMAIN=example.com scripts/public-exposure-check/check.sh
#
# Needs curl, openssl, and Docker for the port scan (skip it with NO_SCAN=1).
# Run it from outside the home network if you can (a phone hotspot), though
# from home also works. See docs/security.md.
set -u

DOMAIN=${PUBLIC_DOMAIN:?set PUBLIC_DOMAIN, the base domain of the public services}
DASH=${DASHBOARD_HOST:-pangolin.$DOMAIN}
FILES=${FILES_HOST:-files.$DOMAIN}
MEDIA=${MEDIA_HOST:-jellyfin.$DOMAIN}
VPS_IP=${VPS_IP:-$(getent hosts "$DASH" | awk '{print $1; exit}')}
FAILED=0

# Always test the public route. At home, DNS answers the media name with a
# local address (split DNS).
curl() { command curl --resolve "$MEDIA:443:$VPS_IP" --resolve "$MEDIA:80:$VPS_IP" "$@"; }

pass() { printf 'PASS  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; FAILED=1; }
# Retry once: a single timeout is not a finding.
code() {
  local c
  c=$(curl -s -m 25 -o /dev/null -w '%{http_code}' "$@" 2>/dev/null)
  [ "$c" = 000 ] && c=$(curl -s -m 25 -o /dev/null -w '%{http_code}' "$@" 2>/dev/null)
  printf '%s' "$c"
}
expect() { # description, expected-regex, actual
  if [[ $3 =~ ^($2)$ ]]; then pass "$1 ($3)"; else fail "$1: got $3, wanted $2"; fi
}
headers() { curl -sI -m 25 "$1" 2>/dev/null | tr -d '\r' | tr '[:upper:]' '[:lower:]'; }

echo "== Public address $VPS_IP"
if [ "${NO_SCAN:-}" != 1 ] && command -v docker >/dev/null; then
  open=$(docker run --rm --network host instrumentisto/nmap -Pn -n -p- --min-rate 500 \
    --max-retries 1 -T4 "$VPS_IP" 2>/dev/null | awk '/^[0-9]+\/tcp +open/ {split($1,a,"/"); printf "%s ", a[1]}')
  expect "only ports 80 and 443 answer on TCP" '80 443 ' "$open"
else
  echo "skip  port scan (no Docker, or NO_SCAN=1)"
fi

echo "== TLS"
expect "TLS 1.1 is refused" 0 "$(echo | openssl s_client -connect "$VPS_IP:443" -servername "$FILES" -tls1_1 2>&1 | grep -c 'Cipher is [^(]')"
expect "TLS 1.3 works" 0 "$(echo | openssl s_client -connect "$VPS_IP:443" -servername "$FILES" -tls1_3 >/dev/null 2>&1; echo $?)"
expect "certificate is valid for the files site" 0 "$(curl -s -m 25 -o /dev/null -w '%{ssl_verify_result}' "https://$FILES/")"
expect "an unknown name gets no certificate" 0 "$(echo | openssl s_client -connect "$VPS_IP:443" -servername "nope-$RANDOM.$DOMAIN" 2>&1 | grep -c 'BEGIN CERTIFICATE')"

echo "== Headers on every site"
for h in "$DASH" "$FILES" "$MEDIA"; do
  hdr=$(headers "https://$h/")
  if grep -q '^strict-transport-security:' <<<"$hdr"; then pass "$h sends HSTS"; else fail "$h sends no HSTS"; fi
  if grep -q '^x-content-type-options: nosniff' <<<"$hdr"; then pass "$h sends nosniff"; else fail "$h sends no nosniff"; fi
  if grep -qE '^server: *[a-z]' <<<"$hdr"; then fail "$h names its server software"; else pass "$h hides its server software"; fi
done

echo "== Things that must not be reachable from the internet"
expect "plain HTTP only redirects" '301|302|308' "$(code "http://$FILES/")"
expect "SFTPGo admin page" 404 "$(code "https://$FILES/web/admin/login")"
expect "SFTPGo admin setup page" 404 "$(code "https://$FILES/web/admin/setup")"
expect "SFTPGo API docs" 404 "$(code "https://$FILES/openapi/swagger-ui")"
expect "Pangolin integration API" 404 "$(code "https://$DASH/v1/orgs")"
expect "Pangolin API needs a login" 401 "$(code "https://$DASH/api/v1/orgs")"
expect "Jellyfin admin data needs a login" 401 "$(code "https://$MEDIA/System/Info")"
expect "Jellyfin user list needs a login" 401 "$(code "https://$MEDIA/Users")"
expect "Jellyfin setup wizard needs a login" '401|404' "$(code "https://$MEDIA/Startup/Configuration")"
expect "Jellyfin login screen lists no users" '\[\]' "$(curl -s -m 25 "https://$MEDIA/Users/Public" | tr -d ' \n')"

echo
if [ "$FAILED" = 0 ]; then echo "All checks passed."; else echo "Some checks failed."; fi
exit "$FAILED"
