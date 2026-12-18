# Conventions

This document defines the engineering standards for the repository. Anything
not covered here should default to whatever a small, disciplined platform
team would do — favor explicitness over cleverness.

## Directory Conventions

```text
homelab/
├── README.md          # high-level overview, not implementation detail
├── .gitignore
├── Makefile
├── docs/               # one file, one question — see Documentation below
├── scripts/            # standalone operational scripts (backup, bootstrap, etc.)
├── devices/            # non-Docker devices and their software (e.g. wall panel)
├── services/           # one directory per deployed service
└── templates/          # boilerplate for new services/docs
```

Every empty directory contains a `.gitkeep` — an empty directory that isn't
meaningfully empty (i.e. it's structural, not incidental) still belongs in
Git.

Every service under `services/` follows the same shape:

```text
services/<service-name>/
├── compose.yml
├── README.md
├── .env.example
├── secrets.enc.env   # sops+age ciphertext — see docs/secrets.md
└── config/
```

Runtime data (volumes, databases, media) never lives in the repo. It lives on
the server that runs the service, under `/DATA/AppData/<service-name>/`. The
repo describes infrastructure; it does not contain state.

## Documentation Conventions

Documentation is infrastructure, not an afterthought. Each doc answers **one**
question, named for the question it answers (`networking.md`, not `notes.md`):

| Doc | Question it answers |
|---|---|
| `architecture.md` | Why is the system shaped this way? |
| `networking.md` | How does traffic get from A to B? |
| `storage.md` | Where does data live, and why there? |
| `backup.md` | What is backed up, how, and how often? |
| `disaster-recovery.md` | If a server dies today, what do I do? |
| `conventions.md` | What are the rules everything else follows? |
| `primary-node.md` | What's set up by hand on the Dell, and how do we rebuild it? |
| `second-node.md` | What's set up by hand on the Mac, and how do we rebuild it? |
| `vps.md` | What's set up by hand on the VPS, and how do we rebuild it? |
| `zimaos.md` | Historical: how did the Dell work when it ran ZimaOS? |
| `roadmap.md` | What are we building, in what order, and why? |
| `secrets.md` | How are secrets stored, and how do they get onto a running container? |

`README.md` stays high-level — a pitch and a map, linking into `docs/` for
anything implementation-specific. If you find yourself explaining *how* a
service is configured in the README, that content belongs in
`services/<name>/README.md` instead.

**Name the machine.** There are two at home, plus the VPS, so "the server" or
"the box" is ambiguous. Write "the Dell" (primary node, `192.168.68.110`),
"the Mac" (second node, `192.168.68.114`) or "the VPS". The Mac used for
everyday work is "the workstation".

**Anything set up by hand on a host goes in that machine's doc**
(`primary-node.md`, `second-node.md` or `vps.md`), with the commands to
recreate it.

## Commit Conventions

Commits are logical and each describes exactly one change, written in
imperative mood (`Add Portainer service`, not `Added` or `Adding`):

```text
Add Portainer service
Configure Portainer volumes
Add AdGuard Home
```

Never commit with `First commit`, `Update`, `Changes`, or similar — a commit
message should let someone reconstruct the history of the project without
reading the diff.

**Note on Conventional Commits:** we're deliberately *not* using the
`feat:`/`fix:`/`chore:` prefix convention. That convention earns its keep when
you're generating changelogs or semantic version bumps for a published
package — neither applies to an infrastructure repo that only ever has one
"release" (whatever's running on the servers right now). Plain imperative
messages are the older and more universal convention (this is Git's own
recommended style); we're choosing it because it's a better fit, not because
it's inherently superior. If this repo ever grows automated changelog
generation, Conventional Commits is the natural upgrade.

## Branching Strategy

- `main` — stable, always deployable. Nothing is pushed to `main` directly;
  everything arrives via pull request (see Branch Protection below).
- `feature/<service>` — deploying or substantially changing one service, e.g.
  `feature/portainer`, `feature/adguard`.
- `docs/<topic>` — documentation/standards work not tied to a single service,
  e.g. `docs/phase-1-foundation`.

Branch names are otherwise `<type>/<short-topic>`, mirroring the commit
scope: one branch, one coherent unit of work, not "misc fixes."

### Branch Protection & CI

Even solo, a PR-gated `main` is worth the friction: it's what turns "did I
remember to sanity-check this" into something the platform enforces instead
of something you have to remember. Configuration on `main`:

- **Require a pull request before merging.** No direct pushes, including from
  admins — if the rule doesn't apply to you, it isn't really a rule.
- **Require status checks to pass** (see CI below) and require the branch to
  be up to date with `main` before merging.
- **No force pushes, no branch deletion** on `main`.
- **Merge strategy: rebase and merge only.** Squash merging would collapse
  the atomic, logically-scoped commits described above into one commit per
  PR, which defeats the point of writing them that way. A plain merge commit
  adds noise without benefit for a single-contributor repo. Rebase keeps
  history linear *and* keeps each commit intact.
- **Required approvals: 0.** GitHub doesn't let an author approve their own
  PR, so requiring approvals on a solo repo would either lock the repo or
  require a bypass — neither is worth it. The required status checks are the
  actual quality gate here; this is a deliberate trade-off for a
  single-maintainer repo, not a best practice to carry into a team repo.

CI (GitHub Actions, runs on every PR into `main`):

| Check | Tool | Scope |
|---|---|---|
| Markdown lint | `markdownlint` | `**/*.md` (except `templates/`) |
| YAML lint | `yamllint` | `**/*.yml`, `**/*.yaml` |
| Shell lint | `shellcheck` | `scripts/**/*.sh` |
| Secret scan | `gitleaks` | entire repo |
| Custom cards build freshness | `esbuild` (`npm run build`) + `git diff --exit-code` | `services/home-assistant/custom-cards/**` |

Kept deliberately cheap — mostly linters, and nothing here touches a server.
Deployment is separate: each server pulls from `main` itself (see
[Deployment](#deployment)). The one exception is the custom-cards build check:
those Lovelace cards compile from `src/` via esbuild (see that service's
`CLAUDE.md`), and deploying only copies files, it doesn't build them — the
committed top-level `.js` files *are* what gets deployed. This job rebuilds
from `src/` in CI and fails if the result doesn't match what's committed, so a
forgotten `npm run build` before a commit is caught before merge instead of
silently shipping stale behavior to the server.

## Deployment

**Treat a merge to `main` as a deployment.** On the Mac, a timer checks `main`
every five minutes and redeploys the services that changed. AdGuard is the
exception: it waits 24 hours there, so that a bad release reaches the Dell
first and can't break DNS on both machines at once.

The Dell uses the same script, but its timer isn't installed yet (as of
2026-12-17). Until it is, deploy there by hand:

```bash
cd /DATA/Infrastructure/homelab && git pull
cd services/<name> && docker compose up -d
```

Add `--force-recreate` if only files under `config/` changed, because
`docker compose up -d` alone won't load them.

- **The VPS is not deployed by this script.** It is the one machine exposed to
  the internet, so it is updated by hand. See [`vps.md`](vps.md#updates).
- **The script's service lists decide what runs where.** When a service moves
  to the other machine or a new one is added, update the list in
  `scripts/second-node-deploy/deploy.sh`. Services that aren't listed, such as
  the media services today, never deploy by themselves.
- **A shared service changes on both machines.** AdGuard, node-exporter and
  cAdvisor use one `compose.yml` each, so an edit has to suit both.

Full behaviour and install steps are in
[`second-node.md`](second-node.md#auto-deploy).

## Compose Conventions

- One `compose.yml` per service, under `services/<name>/`. No multi-service
  mega-compose files — each service is independently deployable and
  removable.
- **Pin image tags.** Never `image: foo:latest`. An unpinned tag means the
  same `git pull` + `docker compose up` can produce a different result on two
  different days — that's the opposite of reproducible.
- Secrets and environment-specific values go in `.env` (gitignored); a
  `.env.example` with placeholder values is committed so the shape of the
  configuration is documented even though the values aren't. The real
  values are also committed, encrypted, as `secrets.enc.env` (sops+age —
  see `secrets.md`); `.env` is generated from it (`make secrets-decrypt
  SERVICE=<name>`), not maintained by hand.
- `restart: unless-stopped` as the default restart policy, so services
  come back after a server reboot by themselves. It also keeps a service that
  was stopped by hand stopped, which the auto-deploy script relies on.
- **Every service sets `mem_limit`.** A per-container ceiling that stops one
  runaway/compromised container from starving the others on its machine, since
  both have under 8 GB of usable RAM (added Phase 5, after an audit found none
  of the 19 services at the time had one). A brand-new service has no usage
  history yet, so start with a conservative estimate; revisit after ~1-2 weeks
  of real traffic using the actual peak (Prometheus/cAdvisor are already
  deployed --
  `max_over_time(container_memory_usage_bytes{name="<service>"}[14d])` gives
  the real number, one result per machine) plus headroom, the same way the
  first 19 services' limits were set. It's expected and fine for every
  service's limit summed together to exceed the machine's total RAM -- this is
  a ceiling against one container going wrong, not a capacity reservation for
  all of them running at max simultaneously.
- **Every service sets the same `logging` block** (`json-file`,
  `max-size: "10m"`, `max-file: "3"`, a 30MB cap per container) -- added
  Phase 5 alongside `mem_limit`, after an audit found unbounded log growth
  was possible on every service. No per-service tuning needed.
- **Every service sets `pids_limit: 512`** -- caps fork-bomb-style runaway
  process spawning, a different axis from the memory ceiling above. Unlike
  `mem_limit`, this doesn't need per-service measurement: 512 is generously
  above what any single-purpose service here needs under normal load, so a
  uniform value is fine.
- **Every service sets `security_opt: [no-new-privileges:true]`** -- blocks
  a compromised process from gaining additional privileges via setuid/
  setgid binaries at exec time. Not redundant with `privileged`/`cap_add`
  (those grant capabilities upfront; this blocks gaining *new* ones), so it
  applies even to services that also need those -- append to an existing
  `security_opt` list rather than duplicating the key (see
  `services/decypharr/compose.yml`). Both this and `pids_limit` were added
  after running Docker Bench for Security during Phase 5.
- **Any deviation from the default non-root, unprivileged, bridge-networked
  shape gets documented, not just added.** If a service ends up running as
  root (no PUID/PGID option, or the image doesn't support one), needs
  `privileged: true`, `cap_add`, `security_opt`, or `network_mode: host` --
  add a section to that service's README explaining the specific need,
  the same day it's added, not as a follow-up. `services/uptime-kuma/
  README.md`'s "Container User" section and `services/tailscale/
  README.md`'s `NET_ADMIN` justification are the pattern to match. This
  became a real gap during the Phase 5 audit: AdGuard runs root with zero
  documentation of why, and Decypharr's `SYS_ADMIN`/`apparmor:unconfined`
  had no justification anywhere.
- `templates/compose.yml.template` has the required shape (pinned tag,
  `mem_limit`, `logging`) ready to copy for a new service.
- Container networking model (shared network vs. per-service isolation) was
  intentionally **not** decided in Phase 1, and no formal rule has been written
  since. In practice, where one service has to reach another, Caddy and
  Prometheus use the machine's LAN address and the published port. That also
  works across the two machines, which a shared Docker network would not.

## What's Deliberately Not Decided Yet

Per the phase philosophy in [`roadmap.md`](roadmap.md), the following are
still undecided: inter-service networking (see the last point above).
HTTPS on the LAN was solved in August 2026 with Caddy and a private
certificate authority (see `services/caddy/README.md`). Publicly trusted TLS
for things shared outside the house is handled on the VPS, by Traefik and
Let's Encrypt (see `services/pangolin/README.md`). Secret
management tooling was decided in Phase 5 (sops+age — see `secrets.md`);
backup scheduling mechanics landed as part of the Phase 4 gate (`backup.md`,
`disaster-recovery.md`).
