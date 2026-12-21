# Uptime Kuma

**Runs on:** the Mac (second node). It moved there from the Dell on 2026-12-17.

Self-hosted uptime/health monitoring with a web dashboard. It watches both
AdGuards and the Dell's services.

It runs on the Mac so that it can report a Dell outage, which it couldn't do
from the Dell itself. The Dell's old copy is stopped and its data is kept as a
fallback, frozen at 2026-12-17. Don't start it while the Mac's copy runs, or
every alert arrives twice.

## What This Is

Uptime Kuma polls configured "monitors" (HTTP(S) endpoints, TCP ports, DNS
queries, ping, and more) on an interval and records up/down history and
response time. It also sends a notification when something goes down — see
"Alerting" below.

## Container User: Root, Matching the Existing Pattern

The image ships two variants: a standard build (runs as root) and a
`-rootless` build (runs as a non-root UID, requires the bind-mount directory
to be pre-owned by that UID). We're using the standard, root build here —
consistent with Portainer and AdGuard, which both ended up running as root
because containerized permission-mapping against `/DATA` proved fiddly (see
`docs/architecture.md`).

This is a deliberate trade-off, not an oversight: it's simpler to deploy
(no `chown` step) but continues a "everything runs as root" pattern rather
than least-privilege. The `-rootless` tag remains an option; it needs the
`chown` described in `docs/storage.md`.

## Database: SQLite, Not Embedded MariaDB

The first-run wizard offers a choice between SQLite (a single file) and an
embedded MariaDB (a second process bundled into the same container,
connected to over a Unix socket — no separate service to deploy). We picked
SQLite: the wizard's own text recommends it for "small-scale deployments,"
which is exactly what a handful of home monitors is. Embedded
MariaDB's only real advantage is write concurrency at a scale (many
monitors, sub-second intervals, multiple writers) this deployment doesn't
have — the cost of a second daemon's baseline memory and startup complexity
on an 8 GB machine isn't worth paying for a scaling problem that
doesn't exist yet.

## Deploy

On the Mac:

```bash
mkdir -p /DATA/AppData/uptime-kuma
cd /DATA/Infrastructure/homelab/services/uptime-kuma
docker compose up -d
```

The `AppData` directory is created explicitly rather than left for Docker to
auto-create on first mount — same habit established with Portainer.

**Backed up nightly by the Mac's own backup**, not by Backrest on the Dell.
Uptime Kuma is stopped for the few seconds the backup takes, so its database
is copied whole (see
[`docs/backup.md`](../../docs/backup.md#the-mac-second-node)).

## First Run

Browse to `http://192.168.68.114:3001`, or `https://uptime.home` once Caddy
and DNS are in place. Unlike Portainer, there's no
setup-timeout mechanic — the first-run screen just waits until you create the
admin account, no rush.

## Monitors

Add a monitor as part of *deploying* a service, not as a later cleanup pass.
Originally only the Phase 2
services below were added; Phase 3 and Phase 4 services went undeployed-to-Kuma
for a while after their own phases shipped and were only backfilled on
2026-07-28.

| Service | Monitor type | Target |
|---|---|---|
| Portainer | HTTP(S) | `https://192.168.68.110:9443` (ignore TLS errors — self-signed cert) |
| AdGuard Home (Dell) | HTTP(S) | `http://192.168.68.110:3000` |
| AdGuard Home (Dell) | DNS | query `192.168.68.110` on port 53, e.g. resolve `example.com` |
| AdGuard Home (Mac) | HTTP(S) | `http://192.168.68.114:3000` |
| AdGuard Home (Mac) | DNS | query `192.168.68.114` on port 53, e.g. resolve `example.com` |
| Prometheus | HTTP(S) | `http://192.168.68.114:9090` |
| Grafana | HTTP(S) | `http://192.168.68.114:3002` |
| cAdvisor | HTTP(S) | `http://192.168.68.110:8080` |
| node-exporter | HTTP(S) | `http://192.168.68.110:9100/metrics` |
| Home Assistant | HTTP(S) | `http://192.168.68.114:8123` |
| Caddy | TCP Port | `192.168.68.114:443` |
| Music Assistant | HTTP(S) | `http://192.168.68.114:8095` |
| Pangolin dashboard (public) | HTTP(S) | `https://pangolin.<your domain>`, every 120 s. A check from the home side against the VPS's public address |
| Public file sharing (whole path) | HTTP(S) | `https://files.<your domain>/web/client/login`, every 120 s. Goes through the VPS, Newt and the Mac to SFTPGo on the Dell, so it catches a break anywhere on that path |
| Jellyfin (public, via VPS) | HTTP(S) | `https://jellyfin.<your domain>/health`, every 120 s |

The Dell's firewall blocks other machines from Prometheus, cAdvisor and
node-exporter, with an exception for `192.168.68.114`. Without that exception
those three monitors report down.

**Backrest** accepts connections only from the Dell itself at the moment, so
the Mac can't check it. Its old target was `http://192.168.68.110:9898`.

**The media services** came back on 2026-12-19, and their monitors were
resumed then (Trailarr's added). SMB is listed here too, but isn't confirmed to
be set up on Ubuntu, so its monitor and Backrest's stay paused:

| Service | Monitor type | Target |
|---|---|---|
| SMB | TCP Port | `192.168.68.110:445` |
| Jellyfin | HTTP(S) | `http://192.168.68.110:8096` |
| Prowlarr | HTTP(S) | `http://192.168.68.110:9696` |
| Radarr | HTTP(S) | `http://192.168.68.110:7878` |
| Sonarr | HTTP(S) | `http://192.168.68.110:8989` |
| Decypharr | HTTP(S) | `http://192.168.68.110:8282` |
| Byparr | HTTP(S) | `http://192.168.68.110:8192/health`, every 900 seconds (see [`services/byparr/README.md`](../byparr/README.md)) |
| Seerr | HTTP(S) | `http://192.168.68.110:5055` |
| Trailarr | HTTP(S) | `http://192.168.68.110:7889` |

Prefetcharr and Tailscale are deliberately **not** monitored here — see
"Known Limitation: Tailscale Isn't Monitored" and "Known Limitation:
Prefetcharr Isn't Monitored" below for why, rather than assuming it was
overlooked.

## DNS: Public Resolvers on Purpose

The container uses 1.1.1.1 and 9.9.9.9 (`compose.yml`). The public monitors
must go out through the VPS, and AdGuard would answer the public Jellyfin name
with the Mac ([split DNS](../caddy/README.md#public-names-at-home-split-dns)).
A new monitor must therefore use an IP address, not a `.home` name.

## Known Limitation: Tailscale Isn't Monitored

We tried and deliberately backed off, rather than never having tried. Two
approaches were ruled out, both while Uptime Kuma still ran on the Dell:

1. **A TCP port check against `41641`** (Tailscale's listening port) always
   reports down — that port is UDP (the WireGuard-style transport), and a
   TCP monitor performs a TCP handshake, so there's nothing there to
   connect to regardless of whether Tailscale is actually healthy.
2. **A Ping check against the server's own Tailscale IP** fails too, but
   for a more structural reason: `uptime-kuma`'s container is *not* on
   `network_mode: host` (only `services/tailscale/` is, per that service's
   README). Its own Tailscale IP only exists inside the network namespace
   Tailscale's container borrowed from the host. Reaching it from
   Uptime Kuma's isolated bridge network means hairpinning back into the
   host and onto an interface a different container claimed — confirmed
   with `docker exec uptime-kuma ping -c3 <lan-ip>` (succeeds) vs.
   `docker exec uptime-kuma ping -c3 <tailscale-ip>` (100% loss, no reply
   at all). From the Mac it fails for a simpler reason: Tailscale runs only
   on the Dell, so the Mac isn't on the tailnet.

A third option — polling Tailscale's own REST API
(`GET /api/v2/tailnet/{tailnet}/devices`) instead of the tailnet interface —
was considered and rejected. It sidesteps the networking problem entirely
(a normal outbound HTTPS call, not tailnet-dependent), but the only
officially documented field is a `lastSeen` timestamp, not a real online
flag; the closer signal (`connectedToControl`) is undocumented and the
subject of an [open upstream feature request](https://github.com/tailscale/tailscale/issues/7209)
to make it official. On top of that, API access tokens expire in 1–90 days
with no longer-lived option, turning "one-time setup" into a recurring
manual-renewal chore for a check that isn't even fully documented. Not worth
it for what this buys.

**Fixing this properly** while both ran on the Dell would have meant
restructuring `services/tailscale/` to *not* use `network_mode: host` —
instead giving it its own isolated namespace that other containers explicitly
join via `network_mode: service:tailscale` — which would let any container
reach the tailnet without full host networking. From the Mac it would mean
putting the Mac on the tailnet too. Either is a real architecture change to a decision already made
and documented in Phase 2, not a tweak, and belongs in a deliberate
networking-model review (Phase 6 territory), not bolted on to fix one
monitor.

**In the meantime:** there's no dashboard history for Tailscale specifically,
but it isn't a monitoring blind spot in practice — every other monitor above
except the Mac's AdGuard depends on the Dell being reachable at all, and remote access (Portainer
from off-network, etc.) breaking is itself an immediate, obvious signal that
Tailscale is down. Coarser than a dedicated check, but not silent.

## Known Limitation: Prefetcharr Isn't Monitored

Prefetcharr (`services/prefetcharr/README.md`) is headless by design — no
web UI, no port, nothing for an HTTP or TCP monitor to check. The correct
monitor type for a service like this is Uptime Kuma's **Docker Container**
check (polls the Docker Engine API for the container's running state,
not a network probe), but that only sees containers on the same machine, so
from the Mac it can't see Prefetcharr on the Dell at all. Even on the Dell it
was turned down, because it requires bind-mounting the host's
`/var/run/docker.sock` into `uptime-kuma`'s own container — deliberately
not done. That socket is root-equivalent control over the *entire*
Docker host, not scoped read-only access to one container's status; adding
it just to monitor one headless service is a bigger security trade-off
than the visibility gap it closes.

**In the meantime:** Prefetcharr's failures aren't silent in practice, just
not dashboarded. A crash (like the log-permission crash-loop hit on
2026-08-15) shows immediately in Portainer as a restarting container, and
a hung-but-running Prefetcharr just means Sonarr stops getting proactive
prefetch triggers — noticeable within a season's watch, not a
silent-forever failure. Revisit if `/var/run/docker.sock` ever gets added
for a stronger reason (monitoring all containers, say) — at that
point, wiring Prefetcharr into it becomes nearly free.

## Alerting

Alerts go to the same ntfy topic as Grafana's. The first deployment left
notifications out on purpose, so that choosing a channel was its own decision.
The topic is entered in Uptime Kuma's own settings, not in `.env`, and is
treated as a secret (see
[`services/grafana/README.md`](../grafana/README.md)).

The Mac itself uses public DNS servers, so alerts still go out when the Dell
is down (see
[`docs/second-node.md`](../../docs/second-node.md#port-53-and-dns)).

## Known Limitation: Monitoring the Monitor

**If the Dell goes down, you are told.** Uptime Kuma runs on the Mac and sees
the Dell's services disappear. Before the move on 2026-12-17 both were on the
Dell, so a Dell outage was silent.

**If the Mac goes down, healthchecks.io tells you.** Grafana and Prometheus
run on the Mac too, so they go down with it. An outside heartbeat pings
healthchecks.io every 5 minutes and stops when the Mac, the power or the
internet does. It also reports Uptime Kuma itself not answering (see
[`docs/second-node.md`](../../docs/second-node.md#heartbeat)).
