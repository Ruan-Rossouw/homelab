# Roadmap

## Project Identity

This project is internally treated as **Homelab as an Engineering Platform**: the
goal is not "get Jellyfin running," it's to build and operate infrastructure the
way a small platform engineering team would — reproducible, documented, and
recoverable from Git alone. Every service deployed is an opportunity to practice
production-grade decisions, not just to get software online.

## Why Phases

This project is built in phases, not in services. Each phase has a single goal
and a clear deliverable, and later phases are not started until the current
phase's deliverable is met.

This mirrors how platform teams roll out new environments: foundation and
standards before workloads, core infrastructure before applications, monitoring
before you need it rather than after an outage. Skipping ahead (e.g. deploying
Jellyfin before Portainer/Tailscale/AdGuard exist) trades short-term
gratification for long-term rework, so we avoid it deliberately.

---

## Where Things Stand (2026-12-17)

Phases 0–5 are complete and Phase 6 is ongoing. The homelab runs on two Ubuntu
machines: the Dell (primary node) and the Mac (second node). The phases below
are a dated record, so "the server" in Phases 0–5 means the Dell, which ran
ZimaOS until about 2026-12-15.

**Next, in order:**

1. Move Tailscale to the Mac, as the one route into the home network (decided
   2026-12-19, see [`vps.md`](vps.md#tailscale-on-the-mac-instead-of-the-dell)).
   Home Assistant, Prometheus, Grafana and Caddy moved there on 2026-12-18,
   the day the Mac's own backup and its outside heartbeat (healthchecks.io)
   started.

**Alongside that, on the Dell:**

- Install the auto-deploy timer. The script is shared with the Mac, where it
  already works.
- Bring back the media services (Jellyfin, Seerr, Sonarr, Radarr, Prowlarr,
  Decypharr, Byparr, Trailarr, Prefetcharr), but not before the internal disk
  has gone a week without a fault.
- Decide how SMB runs on Ubuntu (see
  [`architecture.md`](architecture.md#documented-exception-smb-uses-zimaoss-native-samba)).

The Dell keeps media, SMB and Backrest. Kubernetes waits for a third
machine, and Immich is an idea for later.

---

## Phase 0 – Foundation (Complete)

**Goal:** Build a reproducible, maintainable development environment before
deploying any services.

**Completed:**

- Install ZimaOS, enable Developer Mode
- Configure SSH, Docker CLI
- Resolve ZimaOS's root-owned `/DATA` permission model
- Create `/DATA/Infrastructure` directory structure
- Initialize Git repository
- Build developer bootstrap (`bootstrap.sh`)
- Redirect Git configuration (`GIT_CONFIG_GLOBAL`)
- Redirect Docker configuration (`DOCKER_CONFIG`)
- Configure XDG directories
- Establish repository conventions
- Create initial documentation (`docs/zimaos.md`)

**Deliverable:** A clean Infrastructure-as-Code foundation that can be
recreated from scratch. ✅

---

## Phase 1 – Repository & Standards (Complete)

**Goal:** Establish engineering standards before infrastructure grows.

**Tasks:**

- [x] Create `docs/roadmap.md` (this document)
- [x] Complete `README.md`
- [x] Define documentation standards (`docs/conventions.md`)
- [x] Define directory conventions (`docs/conventions.md`)
- [x] Create `docs/architecture.md`
- [x] Create `docs/networking.md`
- [x] Create `docs/storage.md`
- [x] Define commit conventions (`docs/conventions.md`)
- [x] Define branching strategy (`docs/conventions.md`; CI + branch protection on `main`)
- [x] Define Compose conventions (`docs/conventions.md`)

**Deliverable:** A fully documented repository with clear engineering
standards. ✅

**Deliberately deferred:** `docs/backup.md` and `docs/disaster-recovery.md`.
`storage.md` flagged that `/DATA/AppData/` — the only thing that would
actually need backing up — is currently empty; the repo itself is already
implicitly multi-copy via Git (Mac + GitHub + server clone). Writing a
backup strategy for data that doesn't exist yet would be speculative. These
become a **hard gate before Phase 4** instead (see below), since Immich and
Home Assistant are where irreplaceable data starts accumulating.

---

## Phase 2 – Core Infrastructure (Complete)

**Goal:** Deploy the essential infrastructure that everything else depends on.

**Services:**

- [x] Portainer
- [x] Tailscale
- [x] AdGuard Home
- [x] SMB

**Focus:** Networking, remote access, DNS, file storage, container management.

**Deliverable:** A secure and manageable infrastructure platform. ✅

---

## Phase 3 – Platform Services (Complete)

**Goal:** Deploy the services that provide ongoing monitoring and management.

**Services:**

- [x] Uptime Kuma
- [x] Prometheus
- [x] Grafana

**Focus:** Monitoring, metrics, dashboards, alerting, health checks.

**Deliverable:** Complete visibility into the health of the homelab. ✅

---

## Phase 4 – Application Services (Complete)

**Goal:** Deploy end-user applications.

**Gate (satisfied 2026-07-26):**

- [x] `docs/backup.md` written, describing a working mechanism, not just a design
- [x] `docs/disaster-recovery.md` written
- [x] A real backup ran (restic via Docker, scheduled by a systemd timer —
      see `backup.md` for why not a native install or `cron`), `restic
      check` passed clean, and a restore was tested and verified
      byte-for-byte, not just assumed to work

This is the phase where irreplaceable data (photos, automation history)
starts accumulating on drives with no RAID redundancy at the disk layer
(see `storage.md`). Jellyfin doesn't carry the same urgency (media is
typically re-acquirable) but ordering the gate before the whole phase is
simpler than tracking it per-service.

**Services:**

- [x] Jellyfin — done (2026-07-28). Built as a full media pipeline, not
      just the player: Prowlarr (indexers), Radarr/Sonarr (movie/TV
      automation), Decypharr (Real-Debrid download client + cloud mount,
      replacing the originally-planned rdt-client/Zurg split),
      FlareSolverr (Cloudflare bypass for indexers), Jellyfin (playback),
      and Seerr (request UI, the successor to the originally-planned
      Jellyseerr). Proven end-to-end with real content, both movies and
      TV. See `services/jellyfin/README.md` for the full build and
      remaining optional polish (iPhone/iPad + Tailscale client testing).
- [x] Home Assistant — closed out 2026-07-29. Platform (host networking,
      no `--privileged`), CBI smart circuit breaker (geyser, official
      Tuya cloud integration, Schedule helper + two automations), and
      HomeKit Controller all done. Deliberately left undone, not
      forgotten: HomeKit Bridge (Controller alone covered what was
      wanted) and the LuxPower/LuxCloud inverter dongle (blocked on
      vendor-app setup, not picked back up). See
      `services/home-assistant/README.md`.
- [x] Immich — re-scoped out of Phase 4 2026-08-15, not just deferred.
      Originally held back (2026-07-29) pending an SSD + RAM upgrade to
      cover its heavier footprint (Postgres + pgvector, Redis, a
      separate ML container). Decision on 2026-08-15: rather than wait
      on a hardware upgrade to run Immich on this single box, pair it
      with the Kubernetes/second-node exploration planned for Phase 6 —
      Immich becomes that second node's first real workload instead of
      a synthetic hello-world deployment, and a second machine solves
      the resource-headroom problem more durably than upgrading the
      first one. Formally out of Phase 4's scope now, tracked under
      Phase 6 instead (see below, including why the second node arrived
      without it). Not blocked on anything else — the
      backup gate was already satisfied (`docs/backup.md`).

**Focus:** Media, home automation, photo management.

**Deliverable:** A production-ready application platform. ✅

---

## Phase 5 – Operations (Complete)

**Goal:** Make the homelab resilient and maintainable.

**Tasks:** Automated backups, restore testing, GitHub Actions (if
appropriate), container updates, security hardening, secret management, UPS
integration, storage monitoring, documentation review.

**Already underway, ahead of this phase formally opening:** automated
backups + restore testing (done, was actually Phase 4's gate), alerting
(ntfy + 6 Grafana Alerting rules), container updates (Renovate, proven
live), and baseline GitHub Actions CI (lint + secret scanning).

**Secret management — closed (2026-08-18).** Evaluated sops+age against
password-manager-backed CLI injection and a hardened-`.env`-only approach;
picked sops+age (see `docs/secrets.md` for the full trade-off writeup).
Rolled out to the only two services with real secrets in `.env`
(Prefetcharr, Grafana) — every other service either has no secret to
migrate or stores it outside `.env` entirely (Decypharr, Home Assistant).
Age key backed up to the password manager; rotation cadence deliberately
deferred, not an open gap.

**Security hardening — closed 2026-08-22 (started and finished same
day).** Wazuh rejected
outright (its indexer alone needs this server's entire RAM budget); picked
Docker Bench for Security + Trivy + Lynis instead, all one-shot/no
persistent footprint. Closed so far: Prometheus/cAdvisor/node-exporter/
FlareSolverr's unauthenticated LAN exposure (host-level firewall, see
`docs/zimaos.md`); resource limits + log rotation across all 19 services,
based on measured peak usage, not guessed; `pids_limit` +
`no-new-privileges` across all 19; Docker daemon `live-restore`; a root
account with no password set (`sudo passwd -S root` showed `NP`); and
root-user justification docs for every service that needed one.
**FlareSolverr → Byparr migration closed (2026-08-22)**: FlareSolverr's
bundled Chromium had no upstream fix available (project stalled);
replaced with [Byparr](https://github.com/ThePhaseless/Byparr)
(`services/byparr/README.md`), confirmed API-compatible from source and
proven against extratorrent-st from the server's own IP before cutover
(1337x excluded — a pre-existing Cloudflare IP ban unrelated to either
tool, and not an indexer in active use). FlareSolverr's container,
compose project, and firewall-restricted port were retired; Byparr
inherited the same LAN-exposure restriction on its own port (8192).
Also deliberately parked, not urgent on a homelab: user namespace
remapping, disabling Docker's userland-proxy, read-only root
filesystems, a Docker daemon audit-rule setup, and a handful of SSH
hardening suggestions from Lynis.

**UPS integration — closed 2026-08-22, no hardware purchased.** This
server is a laptop with a real, present internal battery (confirmed via
`/sys/class/power_supply/BAT0/`, already exposed to Prometheus by
node-exporter with no extra setup) — used as the UPS instead of buying
one. A Grafana Alerting rule fires instantly on mains loss
(`server_on_battery_power`, reusing the existing ntfy channel), and a
new host-level systemd timer (`docs/zimaos.md`'s "Battery-Based Graceful
Shutdown" section — the repo's first genuine recurring `.timer`, not
just an at-boot oneshot) shuts the box down cleanly once the battery
hits 20%, before it's actually exhausted. BIOS AC Recovery already
handles booting back up unattended once power returns. **Known caveat,
not yet closed**: the battery is measurably degraded (~76% of original
design capacity, Dell `Y3F7Y6B`) and real runtime under this server's
actual load hasn't been measured — 20% is a conservative starting
threshold, to be tuned after a real unplug test.

**Deeper storage monitoring — closed 2026-08-22.** `docs/storage.md` was
explicit that all three drives are single points of failure with no
RAID at any layer, but nothing watched for a drive actually *dying* —
only for "drive is full." Added SMART health monitoring via a host-level
systemd timer (`docs/zimaos.md`'s "SMART Disk Health Capture") feeding
node-exporter's textfile collector, backing two new Grafana alerts
(overall health FAILED, and Reallocated/Pending sector counts going
nonzero — the earlier warning sign). Also closed a real gap found along
the way: `/DATA/Media`, the most actively-growing volume, had no
capacity alert at all, unlike `/DATA` and `/DATA/Backup`. Known,
documented limitation: the sector-count alert only covers SATA
attributes, not NVMe.

**Documentation review — closed 2026-08-22.** Found real drift while
doing it, not just polish: 10 service READMEs each independently
hand-copied a full port table (the root cause of the FlareSolverr/Byparr
drift above), consolidated into a single canonical table in
`docs/networking.md`; `docs/storage.md` and this section both had stale
"in progress" language left over from phases/tasks that had already
closed. See `docs/networking.md`'s "Port Map" section for the
consolidated table.

**Since the move to Ubuntu:** several items in this phase were settings on the
ZimaOS host itself, not in Compose: the firewall rules, the battery shutdown
timer, the SMART timer and Docker's `live-restore`. The links above describe
the ZimaOS versions. See [`primary-node.md`](primary-node.md) for what exists
on the Dell today.

**Deliverable:** A self-maintaining platform with tested recovery procedures. ✅

---

## Phase 6 – Continuous Improvement

This phase never ends. Possible future additions, roughly in order of
likely relevance: Kubernetes, Terraform, Ansible, GitOps, publicly trusted
certificates, identity provider / SSO, object storage, local AI workloads,
additional monitoring, VLANs, high availability. A LAN-only reverse proxy with
HTTPS (Caddy) was pulled forward on 2026-08-01; see
`services/caddy/README.md`. Publicly trusted certificates arrive with the VPS
(see below).

### Auto-deploy (2026-09-03, shared by both nodes since 2026-12-17)

**A first, small slice of CD landed 2026-09-03**: a host-level systemd
timer that deploys after every merge to `main`. Deliberately pull-based
(poller, not a push-triggered runner) — this repo is public, and a self-hosted
GitHub Actions runner is real attack surface there. It's also the same
reconciliation model ArgoCD uses, so it would carry over if Kubernetes is ever
picked up.

On 2026-12-17 the Dell-only script was replaced by one script for both
machines ([`second-node.md`](second-node.md#auto-deploy)). It is installed and
proven on the Mac, and still to be installed on the Dell.

### ZimaOS to Ubuntu (about 2026-12-15)

The Dell moved from ZimaOS to Ubuntu Server 26.04 LTS. The services kept their
Compose files; what changed is the host around them, documented in
[`primary-node.md`](primary-node.md). [`zimaos.md`](zimaos.md) stays as the
historical record.

Not everything came back at once:

- **The media services are still stopped.** The internal disk stalled once on
  2026-12-16 and recovered by itself, so they wait until it has gone a week
  without a fault.
- **The two USB drives are mounted read-only on purpose**, so local backups to
  `/DATA/Backup` are off. The nightly backup to Backblaze B2 works.
- **SMB needs a new decision**, because it relied on ZimaOS's built-in Samba.

### Second node (2026-12-16)

A 2013 MacBook Pro joined as the second node, running Ubuntu Server and plain
Docker Compose ([`second-node.md`](second-node.md)). It runs a second AdGuard
Home, so DNS survives a Dell outage, and has been the home of Uptime Kuma since
2026-12-17, so a Dell outage is noticed from outside the Dell. Prometheus and
the Grafana alerts now cover both machines.

This is **not** the Kubernetes cluster that earlier plans tied to a second
machine. See
[`architecture.md`](architecture.md#two-nodes-and-how-the-work-is-split) for
why it runs Compose.

### Public Access Through a VPS (planned 2026-12-18)

**Goal:** give people outside the house a plain web address, and a username and
password or a link, with nothing to install. This came from a real case:
someone who wasn't technical was asked to install Tailscale to get a few files,
and gave up halfway.

**Decision:** self-hosted [Pangolin](../services/pangolin/README.md) on a
small Vultr VPS (London for now, Johannesburg later), with
[Newt](../services/newt/README.md) on the Mac as the tunnel's home end, and
[File Browser](../services/file-browser/README.md) as the first thing
published. The home connection is behind CGNAT, so nothing can reach the house
directly, and a tunnel that dials out is the only way in. The machine and its
setup are in [`vps.md`](vps.md).

**Considered and left out:**

- **Cloudflare Tunnel or Cloudflare's proxy.** It would avoid the VPS, but the
  free plan restricts streaming media through the proxy, caps uploads at
  100 MB, and puts a third party in the path. Cloudflare is used for DNS only.
- **Pangolin Cloud.** A free tier exists. Kept as a fallback if running the VPS
  proves a burden.
- **Home Assistant and SMB.** Not published. See
  [`vps.md`](vps.md#what-is-deliberately-not-published).

The "No Direct WAN Exposure" principle in
[`networking.md`](networking.md#principle-no-direct-wan-exposure) still holds
for the house. The exposure moved to a machine that can be thrown away.

**Not built yet:** all of it. The service files exist and have been checked for
syntax only. Jellyfin is published after its own disk check, and Tailscale
Funnel is removed once it is.

### Immich and Kubernetes (ideas for later)

Immich was re-scoped out of Phase 4 on 2026-08-15 (see above) and tied to a
Kubernetes second node: a second machine, joined as a real multi-node cluster,
with Immich as its first workload. The second machine has arrived, but that
plan didn't come with it. Neither has to wait for the other.

**Kubernetes waits for a third machine** (decided 2026-12-17). Automatic
failover normally needs three, so it will be looked at again once one is
available. Immich isn't scheduled.

Worth remembering if picked up: Immich's first-ever deployment coinciding with
this project's first-ever Kubernetes deployment stacks two new, unfamiliar
things on top of a workload holding irreplaceable photos. Standing Immich up
standalone on Compose first (on whichever box), then migrating it into the
cluster once Kubernetes itself is proven, is the safer order if that risk ever
matters more than the learning value of doing both at once.

---

The goal is to continuously improve the platform while maintaining the
architectural standards established in the earlier phases.

---

## Services Roadmap (deployment order)

1. Portainer
2. Tailscale
3. AdGuard Home
4. SMB
5. Uptime Kuma
6. Prometheus
7. Grafana
8. Jellyfin pipeline — Prowlarr, Radarr, Sonarr, Decypharr, FlareSolverr
   (replaced by Byparr, 2026-08-22), Jellyfin, Seerr (done, 2026-07-28)
9. Home Assistant (done, 2026-07-29)

This is the order in which services were first deployed, not what is running
now; see [`networking.md`](networking.md#port-map) for that. Immich isn't in
the list because it was re-scoped to Phase 6 (see above).

Each service is expected to be production quality: independent Compose
project, isolated, documented, version controlled.
