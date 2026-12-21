# Homelab

**Homelab as an Engineering Platform.**

This repository is the source of truth for a self-hosted homelab, built the
way a small platform engineering team would build infrastructure for a
company — not just "get services running," but reproducible, documented, and
recoverable from Git alone.

The servers are deployment targets, not the product. If either were lost
tomorrow, the goal is to recreate everything from this repository and its
documentation.

## The Machines

Two old laptops, both running Ubuntu Server 26.04 LTS and plain Docker
Compose, plus (planned) a small rented VPS that is the only thing exposed to
the internet:

| Machine | Address | Runs |
|---|---|---|
| **The Dell** (primary node), Inspiron 3580 | `192.168.68.110` | AdGuard Home (primary DNS), Portainer, Tailscale, Backrest, node-exporter, cAdvisor |
| **The Mac** (second node), 2013 MacBook Pro | `192.168.68.114` | AdGuard Home (secondary DNS), Caddy, Home Assistant, Prometheus, Grafana, Uptime Kuma, node-exporter, cAdvisor |
| **The VPS** (planned), Vultr Johannesburg | Public; not recorded here | Pangolin, the public edge. See [`docs/vps.md`](docs/vps.md) |

The Dell ran ZimaOS until about 2026-12-15. The media services haven't been
started again since that move; see [Status](#status).

## How This Works

```text
Workstation → pull request → GitHub main → server pulls → docker compose up
```

Changes go through Git, not straight onto a server. Every service is an
independent Docker Compose project — no vendor app store, no undocumented
manual configuration. See [`docs/conventions.md`](docs/conventions.md) for the
exact rules.

On the Mac, the last two steps are automatic: a timer checks `main` every five
minutes and redeploys what changed. The Dell will use the same script, but its
timer isn't installed yet, so deploying there is still a manual `git pull` and
`docker compose up -d`. See
[`docs/second-node.md`](docs/second-node.md#auto-deploy).

## Project Structure

```text
homelab/
├── devices/       # non-Docker devices and their software (e.g. wall panel)
├── docs/          # architecture, networking, storage, conventions, roadmap
├── scripts/       # standalone operational scripts, including auto-deploy
├── services/      # one directory per service (compose.yml, README, config)
└── templates/     # boilerplate for new services/docs
```

## Documentation

| Doc | Answers |
|---|---|
| [`roadmap.md`](docs/roadmap.md) | What are we building, in what order, and why? |
| [`architecture.md`](docs/architecture.md) | Why is the system shaped this way? |
| [`conventions.md`](docs/conventions.md) | What rules does everything follow? |
| [`networking.md`](docs/networking.md) | How does traffic get from A to B, and what runs where? |
| [`storage.md`](docs/storage.md) | Where does data live, and why there? |
| [`backup.md`](docs/backup.md) | What is backed up, how, and how often? |
| [`monitoring.md`](docs/monitoring.md) | How would I find out something is wrong, who used the public services, and what repairs itself? |
| [`disaster-recovery.md`](docs/disaster-recovery.md) | If a server dies today, what do I do? |
| [`secrets.md`](docs/secrets.md) | How are secrets stored, and how do they reach a container? |
| [`primary-node.md`](docs/primary-node.md) | What's set up by hand on the Dell, and how do we rebuild it? |
| [`second-node.md`](docs/second-node.md) | What's set up by hand on the Mac, and how do we rebuild it? |
| [`vps.md`](docs/vps.md) | What's set up by hand on the VPS, and how do we rebuild it? |
| [`zimaos.md`](docs/zimaos.md) | Historical: how did the Dell work when it ran ZimaOS? |

## Status

As of 2026-12-17, Phases 0–5 are complete and the project is in **Phase 6 –
Continuous Improvement**. Right now it is settling in after two big changes:
the Dell's move from ZimaOS to Ubuntu, and the arrival of the Mac.

- **Running:** everything in the table above.
- **Not running since the move:** the media services (Jellyfin, Seerr, Sonarr,
  Radarr, Prowlarr, Decypharr, Byparr, Trailarr, Prefetcharr). They return to
  the Dell once its internal disk has gone a week without a fault.
- **Backups:** each machine backs up to its own Backblaze B2 bucket every
  night. Local backups to the Dell's USB drive are off.
- **In progress:** sharing files and media with people outside the house
  through Pangolin on a VPS, because the home connection is behind CGNAT. The
  service files and the setup guide are written, and none of it has been built
  yet. See [`docs/vps.md`](docs/vps.md).
- **Next:** add Tailscale on the Mac, then bring the media
  services and file sharing back on the Dell.

See [`docs/roadmap.md`](docs/roadmap.md) for the full phase breakdown.
