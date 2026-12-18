# Architecture

This document answers: **why is the system shaped this way?** For *what* is
being built and *when*, see [`roadmap.md`](roadmap.md). For the rules
everything follows, see [`conventions.md`](conventions.md). For how each
machine is set up, see [`primary-node.md`](primary-node.md) and
[`second-node.md`](second-node.md). [`zimaos.md`](zimaos.md) is a historical
record of the OS the Dell ran until December 2026.

## Core Principle: The Repository Is the Product

The operating system is a deployment target, not the system of record. If a
server were lost tomorrow, the goal is to recreate everything from Git and
documentation alone — a fresh Ubuntu install, the manual steps in that
machine's doc and a `git clone` should get back to a known state.

This inverts the instinct a lot of self-hosters start with, which is to
configure the box directly (SSH in, `docker run` something, tweak a file by
hand) and treat that running state as the source of truth. That approach
works right up until the disk fails or a setting is forgotten, at which point
the "documentation" is whatever you can remember. Treating the repo as the
source of truth means a server is disposable: it holds *state* (running
containers, media, databases) but not *definition* (how those containers are
configured, why they're networked the way they are).

The move from ZimaOS to Ubuntu in December 2026 was a real test of this: the
OS was replaced and the same `services/` directory carried on.

## Two Nodes, and How the Work Is Split

Until December 2026 everything ran on one machine. There are now two: the Dell
(primary node) and the Mac (second node), a 2013 MacBook Pro. A second machine
fixes three things one machine can't:

1. **DNS survives an outage.** Each node runs its own AdGuard Home, and the
   Deco hands out both addresses. With only one, the whole house loses DNS
   whenever the Dell is down.
2. **Monitoring is outside the thing it monitors.** Uptime Kuma runs on the
   Mac, so a dead Dell is detected from elsewhere. On the Dell, it would have
   gone down with everything it was watching.
3. **Headroom.** Each machine has under 8 GB of usable RAM. Splitting the
   services takes pressure off the Dell.

The split follows from what each machine is:

| Node | Suited to | Because |
|---|---|---|
| The Dell | Media, file sharing, backups | The external drives are attached to it |
| The Mac | Small, steady services that should outlive a Dell fault | It has an SSD, but only 228 GB of it, and half the CPU threads |
| The VPS (planned) | The public edge for sharing outside the house | The home connection is behind CGNAT, so only a machine with a public address can accept visitors. See [`vps.md`](vps.md) |

Home Assistant moved to the Mac on 2026-12-18, once the Mac had its own
backup, and Prometheus and Grafana followed the same day. Caddy may follow;
see [`roadmap.md`](roadmap.md) for the order and
[`networking.md`](networking.md#port-map) for what runs where today.

**The nodes are deliberately independent.** This is two Docker Compose hosts,
not a cluster: no scheduler, no shared storage and no automatic failover.
Earlier plans had the second node arriving as a Kubernetes cluster. Plain
Compose solved the actual problems without putting a new, unfamiliar layer
under DNS and monitoring. The cost is that some things must be done twice. The
two AdGuards, for example, don't sync, so a settings change has to be made on
both.

Both nodes use the same `services/<name>/compose.yml`. Which services a node
runs is decided by its list in the deploy script, not by separate copies of
the files.

## Deployment Flow

```text
Workstation → pull request → GitHub main → server pulls → docker compose up
```

The last two steps are automated by a timer that checks `main` every five
minutes, using one script for both machines
([`second-node.md`](second-node.md#auto-deploy)). It is running on the Mac. It
isn't installed on the Dell yet, so there they are still done by hand.

Changes are made in a Git checkout and merged, not applied to a running
service. A server is almost never edited directly except for genuine emergency
fixes — and any emergency fix gets backported into a commit afterward rather
than left as undocumented drift. This is the same discipline as "no console
changes in prod": if a change didn't go through Git, it doesn't officially
exist, and the next deploy risks silently overwriting it.

## Docker Philosophy

No vendor app store. Every service is a standalone Docker Compose project
(see the Compose Conventions in `conventions.md`) rather than a vendor-managed
install. The choice was first made against the ZimaOS App Store, for three
reasons that still hold:

1. **Portability.** A `compose.yml` runs the same on the Dell as it does on
   the Mac, or would on a cloud VM or a future replacement box. A ZimaOS App
   Store install did not — it was tied to ZimaOS's own management layer.
2. **Inspectability.** Compose files are plain text in Git; an App Store
   install's configuration lived in ZimaOS's own database, invisible to
   version control.
3. **Minimal vendor lock-in.** The OS is treated as a Linux host that happens
   to run Docker, not as a platform to build on top of. This document used to
   predict that replacing ZimaOS with plain Debian would need little to no
   change under `services/`. That paid off when the Dell moved to Ubuntu.

Runtime data (databases, media, container state) lives on each server under
`/DATA/AppData/<service>/`, never inside the repo — the repo defines
infrastructure, it doesn't store state.

### Documented Exception: SMB Uses ZimaOS's Native Samba

**Status: to be decided again.** This exception was scoped to staying on
ZimaOS, with a rule that leaving ZimaOS meant revisiting it from scratch. That
has now happened: the Dell moved to Ubuntu in December 2026 and ZimaOS's Samba
toggle went with the old OS. How SMB should run on Ubuntu (a container like
everything else, or Ubuntu's own Samba package) is an open decision. The
original reasoning is kept here as input to it.

On ZimaOS, SMB (`services/smb/`) was deployed via the OS's built-in Samba
toggle, not a container — the one deliberate exception to "everything through
Docker Compose". The reasoning was specific to *this* service, not a general
loosening of the rule:

- SMB fundamentally requires mapping network users/permissions onto the
  underlying ownership of `/DATA`. That's precisely the category of problem
  that had already caused friction twice (Portainer and AdGuard both ended
  up running as root partly because containerized permission-mapping
  against `/DATA` is genuinely fiddly). ZimaOS's native Samba was built by
  the OS vendor for its own storage layout and user accounts, and already
  handled that mapping correctly. **No longer applies:** Ubuntu has no such
  built-in mapping.
- Unlike Portainer or AdGuard — generic tools ZimaOS had no special
  competency in — file sharing tied to storage is the one thing a NAS
  appliance OS is actually specialized for. Refusing the native option
  to preserve Docker purity would have meant fighting the platform on the
  exact thing it was built to do well. **No longer applies:** Ubuntu Server is
  a general-purpose OS.
- A second, containerized Samba server alongside would have risked the same
  class of port conflict already hit once with AdGuard (port 80 vs. 3000),
  this time on 445. **Applies only if** a Samba server is also installed on
  the host.

The real cost, stated plainly: native Samba's configuration lived in
ZimaOS's own database, not Git. `services/smb/README.md` kept it recoverable
as a precise manual runbook. Whatever replaces it should do better, since
configuration on Ubuntu can be a plain file in this repository.

## The ZimaOS Permission Model and the Developer Environment

**This section is history.** It explains a workaround that shaped the early
project and the principle behind it. Neither node runs ZimaOS any more.

Early on, we discovered ZimaOS was an **appliance OS**, not a general-purpose
Linux distribution: `HOME=/DATA`, but `/DATA` itself was `root:root`, which
silently broke Git, SSH, Docker, and any tool that expected to write to
`$HOME`. Full details are in [`zimaos.md`](zimaos.md); the architectural
decision worth recording here is *how* we responded to it.

The tempting fix would have been to fight the OS — `chown` the data
partition, patch permissions, or otherwise force ZimaOS to behave like a
normal distro. We rejected that: undocumented system-level permission changes
are exactly the kind of undiscoverable drift this whole project exists to
avoid, and ZimaOS updates could have silently reverted or conflicted with
them.

Instead we built a self-contained developer environment under
`/DATA/Infrastructure/developer/`, following the XDG Base Directory
Specification, and redirected tooling to it via a sourced `bootstrap.sh`
(`GIT_CONFIG_GLOBAL`, `DOCKER_CONFIG`, `XDG_CONFIG_HOME`, `XDG_CACHE_HOME`,
`XDG_STATE_HOME`). This was the same principle as the Docker decision above,
applied one layer down: work *with* the platform's constraints using
standard, portable mechanisms, rather than reshaping the platform itself.

Ubuntu is a general-purpose OS, so the constraint that made this necessary is
gone. The principle still applies: use each platform's standard mechanisms,
and write down anything changed on the host.

## Design Priorities

In rough order, when priorities conflict:

1. **Clean architecture** — decisions should be explainable, not just
   functional. "It works" is necessary, not sufficient.
2. **Reproducibility** — anything not reproducible from Git is treated as a
   bug, even if it currently works.
3. **Documentation** — a decision without a written "why" will look
   arbitrary or get silently reversed in six months.
4. **Git version control** — every change to infrastructure definition goes
   through Git; see the Deployment Flow above.
5. **Easy migration** — minimize anything that ties the system to this
   specific box, this specific OS, or this specific ISP/network. The OS part
   was put to the test in December 2026.
6. **Minimal vendor lock-in** — prefer open, standard tooling (Docker
   Compose, plain XDG dirs) over platform-specific features (such as the
   ZimaOS App Store), even when the platform-specific option is faster to set up.
7. **Professional standards** — build it the way a small platform
   engineering team would for a company, not the way a one-off home project
   gets built. See the project framing in `roadmap.md`.

These are ordered because they occasionally trade off against each other —
e.g. the ZimaOS workaround described above cost an evening of setup (against
"fast") to buy reproducibility and minimal lock-in. When a future decision has
to pick between these, prefer the one earlier in this list.
