# AdGuard Home

**Runs on:** both machines, the Dell (primary node) and the Mac (second node).

Network-wide DNS filtering and local DNS resolution. There are two separate
instances, so DNS keeps working when one machine is down:

| Instance | Address | Web UI |
|---|---|---|
| First DNS, on the Dell | `192.168.68.110` | `http://192.168.68.110:3000` |
| Second DNS, on the Mac | `192.168.68.114` | `http://192.168.68.114:3000` |

**They don't sync settings.** Blocklists, upstream servers and `.home` names
must be changed on both. Devices may ask either one at any time, so a name
that exists on only one of them works some of the time and fails the rest.

## What This Is, Mechanically

AdGuard Home is a DNS server. Every device on the network resolves domain
names (`example.com` → an IP address) by asking *some* DNS server; normally
that's the ISP's or a public one (`1.1.1.1`, `8.8.8.8`). Once devices are
pointed at AdGuard instead, every query passes through it first: known
ad/tracker domains get blocked (returned as `0.0.0.0`/NXDOMAIN) via
subscribed blocklists, everything else gets forwarded on to an upstream
resolver and returned normally. It also lets you define custom local DNS
records — e.g. `portainer.home` → `192.168.68.110` — as a friendlier
alternative to remembering IPs and ports (see "Adding a `.home` Name" below).

**Deliberately out of scope:** AdGuard Home also has a built-in DHCP server.
We are not using it — the Deco already handles DHCP for the network, and
running two DHCP servers on one network causes real, hard-to-diagnose
conflicts (two authorities handing out potentially different leases).
AdGuard here does exactly one job: DNS.

## Container User: Root — Structural, Not Just Convenience

Unlike Uptime Kuma (which ships an official `-rootless` tag but uses the
root build anyway, for `/DATA` permission-mapping convenience — see
`services/uptime-kuma/README.md`'s "Container User" section), AdGuard
doesn't actually have a non-root path available in the first place: the
official `adguard/adguardhome` image supports neither PUID/PGID-style
env vars (unlike the linuxserver.io images used elsewhere in this repo)
nor a rootless build variant. Only unofficial third-party forks
(`11notes/adguard`, `lkpot/adguardhome`) offer that, which would mean
trusting a different maintainer's image, not a config change on this one.

There's also a structural reason beyond image choice: AdGuard binds port
53 for DNS, one of Linux's privileged ports (<1024) that traditionally
requires root or the `CAP_NET_BIND_SERVICE` capability to bind at all —
so even a hypothetical non-root variant would need that capability
granted back specifically for this to work.

Consistent with the same pattern as Portainer and Uptime Kuma (see
`docs/architecture.md`) — running as root here isn't an oversight.

## Before You Deploy: Check Port 53

```bash
sudo ss -tulpn | grep ':53 '
```

If anything is already listening on port 53, AdGuard's container will fail
to bind it. On Ubuntu that is `systemd-resolved`'s stub listener, which is on
by default. [`docs/second-node.md`](../../docs/second-node.md#port-53-and-dns)
has the steps to turn it off, as done on the Mac; for the Dell, see
[`docs/primary-node.md`](../../docs/primary-node.md). This isn't something to
work around in the compose file, since the compose file already does the
right thing (explicit port publish, same as any other service here).

## Deploy

```bash
mkdir -p /DATA/AppData/adguard/work /DATA/AppData/adguard/conf
cd /DATA/Infrastructure/homelab/services/adguard
docker compose up -d
```

The steps are the same on both machines. Once auto-deploy runs on both, the
Mac takes a new AdGuard version 24 hours after the Dell, so a bad release
can't break both at once (see
[`docs/second-node.md`](../../docs/second-node.md#auto-deploy)).

## First Run

Browse to port `3000` on the machine you are setting up (the addresses are in
the table above) for the setup wizard. The examples below use the Dell's
address. DNS on port 53
defaults correctly — **but on the admin web interface step, explicitly set
the port to `3000`, don't accept whatever the wizard suggests.** It has been
observed suggesting port `80` here, which `compose.yml` doesn't publish to
the host at all; accepting it silently moves AdGuard's UI somewhere
unreachable. See "Known Gotcha" below if this has already happened to you.
Unlike Portainer, there's no setup-token/timeout mechanic here — the wizard
just runs until you complete it.

## Known Gotcha: Wizard Defaults the Admin Port to 80

**Symptom:** setup wizard completes, then `http://192.168.68.110:3000` gives
"unable to connect." When this happened, the server still ran ZimaOS, so the
browser landed on ZimaOS's own dashboard on port 80 instead of AdGuard. No
service uses port 80 now.

**Cause:** the wizard reconfigured AdGuard's admin interface to listen on
port 80 inside the container (confirm via `docker logs adguard`, look for
`starting plain server server=plain addr=0.0.0.0:80`). Port 80 was never
published to the host, so nothing answers on `:3000` anymore.

**Fix:**

```bash
docker compose stop adguard
sudo sed -i 's/address: 0.0.0.0:80/address: 0.0.0.0:3000/' \
  /DATA/AppData/adguard/conf/AdGuardHome.yaml
docker compose up -d adguard
```

Confirm with `docker logs adguard --tail 5` — it should show
`addr=0.0.0.0:3000` — then `http://192.168.68.110:3000` loads normally.

## Recommended Configuration (Post-Setup)

Changes worth making from AdGuard's defaults, in Settings, **on both
instances**:

- **DNS Settings → Upstream DNS servers:** switch from plain DNS to an
  encrypted upstream, e.g. `https://dns.cloudflare.com/dns-query` (DoH) or
  `tls://1.1.1.1` (DoT). By default, AdGuard forwards unresolved queries as
  plain DNS, meaning the ISP can see every domain every device visits at
  the DNS level. This closes that specific leak — it doesn't hide traffic
  in general (TLS SNI still reveals the domain over the connection itself),
  but it's a real, free improvement, consistent with preferring HTTPS/
  Tailscale over cleartext elsewhere in this repo.
- **DNS Settings → Enable DNSSEC.** Validates DNS responses haven't been
  tampered with in transit. Low-cost, rarely breaks anything.
- **Filters → DNS blocklists:** keep the default AdGuard filter, optionally
  add one well-curated list like **OISD** rather than stacking several
  overlapping ones. Every blocklist is checked on every query from every
  device, on machines with only 8 GB of RAM — one good
  list plus the default is the right amount for a home network.
- **Settings → Encryption: leave disabled.** This exposes AdGuard as a
  public DoH/DoT server — i.e. accepting encrypted DNS queries from
  *outside* the network. Enabling it would reopen exactly the WAN exposure
  `docs/networking.md` commits against. Not needed: devices reach AdGuard
  over the LAN or Tailscale, never the open internet.

Left at default deliberately: query log / statistics retention (useful for
troubleshooting later, DNS logs are tiny) and per-client settings (no need
for per-device rules yet — YAGNI until there's an actual reason).

## The One Public Name Rewritten

Both AdGuards also answer `jellyfin.<domain>` with `192.168.68.114`, so devices
at home reach Jellyfin without leaving the house
([split DNS](../caddy/README.md#public-names-at-home-split-dns)). Added
2026-12-22 by editing `AdGuardHome.yaml` with the container stopped, one machine
at a time; the previous file is beside it as `.before-split-dns`.

## Adding a `.home` Name

Nothing to do in AdGuard. Since 2026-12-18 both AdGuards have one DNS rewrite,
`*.home → 192.168.68.114`, which sends every `.home` name to Caddy on the Mac.
Caddy passes each request on to whichever machine runs the service.

Add the name to Caddy's certificate and Caddyfile (see
[`services/caddy/README.md`](../caddy/README.md#adding-another-service)).

Check both, from any device on the network:

```bash
nslookup example.home 192.168.68.110
nslookup example.home 192.168.68.114
```

## How Devices Get It

Devices only use AdGuard because the Deco tells them to. Its DHCP settings
hand out `192.168.68.110` as the first DNS server and `192.168.68.114` as the
second. Devices pick up a change when they renew their DHCP lease; no
per-device configuration is needed.

The second server exists because a single AdGuard is a single point of
failure: if it's down, nothing in the house resolves domain names. The
original plan was a public resolver like `1.1.1.1` as the fallback. A second
AdGuard is better, because it keeps the blocking and the `.home` names. Not
every device switches to the second server promptly, so a short delay is
possible when the first one is down.

The wall panel is the exception: its settings are fixed by hand to
`192.168.68.110` only (see
[`devices/frameo-wall-panel`](../../devices/frameo-wall-panel/README.md)).
