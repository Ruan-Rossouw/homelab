#!/usr/bin/env bash
# Keeps the home connection's public address on a CrowdSec allowlist, so a ban
# triggered by something at home can never cut off Newt (and with it every
# published service). The address comes from the live WireGuard peer: it is
# where Newt really connects from, and it follows the address if the ISP
# changes it. Run every 10 minutes by newt-allowlist.timer.
#
# Trade-off: traffic from the house is never blocked by CrowdSec. Anything
# inside the house is already past every gate, so this gives up nothing.
set -euo pipefail

LIST=newt-home
EXPIRES=${EXPIRES:-1h}

docker exec crowdsec cscli allowlists create "$LIST" \
  -d "Public address of the home connection, read from the WireGuard peer" \
  >/dev/null 2>&1 || true

ips=$(docker exec gerbil wg show all endpoints 2>/dev/null \
  | awk '{print $3}' | sed 's/:[0-9]*$//' \
  | grep -E '^([0-9]{1,3}\.){3}[0-9]{1,3}$' | sort -u || true)

if [ -z "$ips" ]; then
  echo "newt-allowlist: no WireGuard peer with an address, leaving the list as it is" >&2
  exit 0
fi
for ip in $ips; do
  # Remove first, so the expiry is renewed instead of the old one kept.
  docker exec crowdsec cscli allowlists remove "$LIST" "$ip" >/dev/null 2>&1 || true
  docker exec crowdsec cscli allowlists add "$LIST" "$ip" -e "$EXPIRES" >/dev/null
done
echo "newt-allowlist: $(echo "$ips" | wc -l) address(es) allowlisted for $EXPIRES"
