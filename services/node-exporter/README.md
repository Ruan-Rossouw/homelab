# node-exporter

**Runs on:** both machines, the Dell (primary node) and the Mac (second node).

Exposes host-level metrics (CPU, memory, disk, network, filesystem) as a
Prometheus scrape target. Part of the Prometheus stack — see
[`services/prometheus/README.md`](../prometheus/README.md) for the full
picture; this file covers only what's specific to this container.

## Why `network_mode: host`, `pid: host`, and a Root Filesystem Mount

This is the most invasive-looking config in the repo so far, so it's worth
being explicit about why each piece is required rather than incidental:

- **`network_mode: host`** — same reasoning as Tailscale: node-exporter
  needs to read the *host's* `/proc`/`/sys`, not a container's isolated
  view of them.
- **`pid: host`** — lets it see host-level process information (needed for
  some collectors) rather than just its own container's process tree.
- **`/:/host:ro,rslave`** — a read-only, recursive-slave mount of the
  entire host root filesystem, paired with `--path.rootfs=/host` so
  node-exporter knows to treat that mount as "the real host" rather than
  monitoring its own container's filesystem. Read-only limits this to
  visibility, not write access — it can see everything, change nothing.

This is the upstream-documented deployment pattern for node-exporter, not a
homelab-specific choice — there's no meaningfully less invasive way to get
real host metrics out of a container, since the alternative (no host
namespace access at all) means it can only ever report on itself.

## Textfile Collector

Added 2026-08-22 (the `--collector.textfile.directory` flag in
`compose.yml`). This is the standard way to feed node-exporter metrics it
can't gather itself: a script on the host writes a `.prom` file into a
directory, and node-exporter re-exposes it alongside its own metrics, with no
extra Prometheus scrape target needed.

The directory is the same on both machines:

```text
/DATA/Infrastructure/node-exporter/textfile_collector
```

| File | Written by | On |
|---|---|---|
| `smart.prom` | a systemd timer that reads SMART disk health | the Dell |
| `backlight.prom` | a systemd timer that reads the screen's state | the Dell |
| `homelab_deploy.prom` | the auto-deploy script | the Mac; the Dell once it is installed there |

The SMART and backlight scripts are described in
[`docs/zimaos.md`](../../docs/zimaos.md#smart-disk-health-capture-textfile-collector),
where they were first built;
[`docs/primary-node.md`](../../docs/primary-node.md) covers the Dell as it is
now. The backlight metric is still called
`zimaos_backlight_on`, because an alert rule uses that name.

In `compose.yml` the path lives under `/host` because the existing
`/:/host:ro,rslave` mount above already gives node-exporter visibility
into that real host path — no new volume mount required, just telling it
where to look.

## Deploy

```bash
cd /DATA/Infrastructure/homelab/services/node-exporter
docker compose up -d
```

The steps are the same on both machines.

No `AppData` directory needed — node-exporter is stateless, it only ever
reports live metrics, nothing persists across a restart.

## First Run

No web UI. Confirm it's working by running this on the machine itself (the
Dell's firewall blocks port `9100` from most other machines):

```bash
curl -s http://localhost:9100/metrics | head -20
```

You should see a stream of `# HELP` / `# TYPE` lines followed by metric
values. Once `services/prometheus/` is deployed, its **Status → Targets**
page is the more useful place to check — it confirms Prometheus can
actually reach and scrape this exporter, not just that it's running.
