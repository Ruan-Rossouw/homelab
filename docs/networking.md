# Networking

This document answers: **how does traffic get from A to B?** For remote
access and DNS *service* deployments, see the Phase 2 entry in
[`roadmap.md`](roadmap.md) — this document covers current physical/network
reality, and marks anything that is only planned.

In this document "the Mac" is always the second node, the 2013 MacBook Pro.
The Mac used for everyday work is called "the workstation".

## Current Topology

```text
Internet
   │
   ▼
ONT (Openserve fiber termination)
   │
   ▼
TP-Link Deco — router + mesh Wi-Fi
   │
   ▼
LAN  192.168.68.0/24
   ├── The Dell (primary node)  192.168.68.110
   └── The Mac (second node)    192.168.68.114
```

- **ISP:** Vodacom, over Openserve fiber, terminated at an ONT.
- **LAN:** the Deco connects directly to the ONT and handles routing itself
  (not sitting behind a separate ISP-supplied router) — one router hop
  between the ONT and the LAN, subnet `192.168.68.0/24`.
- **The Dell:** `192.168.68.110`, hostname `dell-homelab-server`.
- **The Mac:** `192.168.68.114`, hostname `home-lab-mac`, wired through a USB
  Ethernet adapter because it has no built-in port.
- **Stable addresses:** both are meant to come from DHCP reservations on the
  Deco, so that DNS, Caddy and Prometheus can point at them directly.

The router path is a change from the original setup, which had a
Vodacom-supplied router between the ONT and the Deco. Removing that hop
simplifies the path and avoids the double-NAT /
two-router-configs-to-keep-in-sync situation that setup implied.

## Server Reachability

- No inbound WAN access is configured — nothing on this network is
  port-forwarded from the internet today, and that's a deliberate default,
  not just an unconfigured gap. The connection is also behind CGNAT, so
  there's no public address to forward from. One service was deliberately
  given a public address another way: Jellyfin, through Tailscale Funnel
  (2026-08-01, see `services/tailscale/README.md`). Jellyfin isn't running at
  the moment. **Planned:** a public web address for sharing files and media,
  through a VPS. See [Public Access](#public-access-planned) below.
- **Remote access is live via Tailscale** (`services/tailscale/`), which runs
  on the Dell only, with `network_mode: host`, so every service on the Dell —
  not just Tailscale itself — is reachable at its tailnet address. Verified
  working: Portainer (`:9443`) reachable from a phone on cellular data, off
  the home network entirely.
- **Subnet routing is enabled** (revised 2026-07-26 — originally scoped to
  server-only, no subnet routing): the Dell advertises `192.168.68.0/24` to
  the tailnet, so any authorized tailnet device can reach the whole home LAN
  by its LAN IP, not just the Dell. That is also how the Mac is reached
  remotely, which means there is no remote access to either node while the
  Dell is down. This was needed because AdGuard DNS rewrites (e.g.
  `portainer.home` → `192.168.68.110`) resolve to LAN IPs, which aren't
  reachable remotely without a routed subnet. **ACL-scoped the same day**:
  only the phone and the workstation (tagged `tag:trusted-lan` in the
  Tailscale admin console) can actually route into the LAN via this subnet —
  other tailnet devices (e.g. an Apple TV) can no longer reach it. See
  `services/tailscale/README.md` for the full ACL policy and the parked
  follow-up (tagging the Dell itself as infrastructure). No exit node is
  advertised.
- **`.home` names are served over HTTPS by Caddy on the Mac**
  (`services/caddy/`, moved from the Dell on 2026-12-18), whichever node the
  service runs on. Both AdGuards answer every `.home` name with the Mac's
  address, through one `*.home` DNS rewrite.

## Principle: No Direct WAN Exposure

Remote access to homelab services goes through an overlay network
(Tailscale) rather than router port-forwarding. Port-forwarding means every
exposed service is directly reachable by anything on the internet and
becomes a standalone attack surface; an overlay network means the only
thing exposed is the VPN endpoint itself, and access is tied to
authenticated devices rather than a port being open. This is a standing
security decision, not an implementation detail — future services should
assume they'll be reached over Tailscale, not by forwarding a port on the
Deco.

## Public Access (Planned)

Decided on 2026-12-18; not built yet. The home connection is behind CGNAT, so
nothing on the internet can start a connection to the house. Public access
therefore runs the other way: the Mac makes an outbound WireGuard tunnel to a
VPS, and the VPS is the public face.

```text
friend's browser ──HTTPS──▶ VPS (Pangolin: Traefik + login)
                               ▲
                               │ WireGuard tunnel, started from home
                               │
                          Newt on the Mac ──LAN──▶ SFTPGo, Jellyfin (the Dell)
```

- **What changes at home:** one container (`services/newt/`) on the Mac, making
  outbound connections only. Still nothing is port-forwarded.
- **What is public:** only what's defined as a resource in Pangolin. Today that
  would be SFTPGo (`services/sftpgo/`, Dell port 8097), and later
  Jellyfin. Home Assistant and SMB are deliberately left out.
- **Names:** a separate domain, with DNS on Cloudflare in DNS-only mode.
  Resources are subdomains pointing at the VPS. The `.home` names and the
  mkcert certificates are for the LAN and don't change. One public name,
  Jellyfin's, is also [answered locally](../services/caddy/README.md#public-names-at-home-split-dns)
  at home.
- **Tailscale is unchanged.** It stays the way in for the household's own
  devices. The VPS joins the tailnet only so it can be administered, with a tag
  and no grants outward, so it can't reach the house over Tailscale.

Setup, hardening and the order to do it in are in [`vps.md`](vps.md). The
services are in `services/pangolin/`, `services/newt/` and
`services/sftpgo/`.

## Second Node Network Buildout

Planned on 2026-08-23 as preparation for a Kubernetes node. The second node
arrived on 2026-12-16 without Kubernetes, so this section separates what
exists from what was only planned.

| Item | State |
|---|---|
| Second node on the LAN, wired, with a reserved address | Done 2026-12-16 |
| Managed switch on the 2nd floor | Planned; not confirmed as installed |
| Wired backhaul between the two Decos | Planned; not confirmed as installed |
| Kubernetes on the second node | Not done; it runs Docker Compose |

### Planned topology

```text
Main Deco (1st floor)
   │  LAN — wired backhaul (replaces the wireless backhaul)
   ▼
Managed Switch (2nd floor, at Second Deco's current spot)
   ├── Second Deco       (backhaul now wired instead of wireless)
   ├── The Dell
   ├── The workstation
   └── The Mac (second node)
```

When this was planned, Second Deco reached Main Deco over wireless mesh
backhaul, and the Dell and the workstation hung off Second Deco directly.
Feeding a managed switch from Main Deco and moving all of them onto it
converts that backhaul hop from wireless to wired — Deco auto-prefers a wired
link the moment it detects one, so this is a reliability upgrade for the whole
house's Wi-Fi, not just a way to add ports for the new node.

**Switch (planned):** managed, gigabit, sized for the 4 devices above plus
headroom for whatever Phase 6 adds next. No PoE — nothing on the network needs
it yet, and a single future PoE AP is cheaper solved with an injector or one
dedicated PoE-safe cable run than by paying a PoE premium on the whole switch
today. **Doesn't need to be Ubiquiti-branded** to support a later full UniFi
buildout: 802.1Q VLAN tagging and RJ45/Cat6 are vendor-neutral standards, so a
standards-compliant managed switch fully interoperates with a future UniFi
gateway/AP setup regardless of brand — a genuine UniFi switch would only add
unified single-pane management via the UniFi Controller, not interoperability.

### Cabling (planned)

The plan is **CCA (copper-clad aluminium), not solid copper**, for the bulk
cable run — solid copper's main advantage is lower resistance over long or
PoE-carrying runs, and all three new runs (Main Deco→Switch, Switch→Second
Deco, Switch→new node) are short and carry no PoE, so that advantage
doesn't apply here. If a PoE AP is ever added later, that run gets its own
short length of solid copper rather than paying the copper premium on the
whole cable run up front.

The Main Deco→Switch run crosses from the 1st to 2nd floor through
existing (disused) telephone-cable wall penetrations, with a few meters
exposed on the outside wall in between (low sun exposure, but still needs
protection from rain/humidity/temperature cycling — indoor-rated cable
jacket isn't rated for any of that). Decided **against** switching to
outdoor-rated Cat6 for that section: outdoor-rated Cat6 is typically
shielded (FTP), which needs different connectors than unshielded indoor
cable plus proper shield grounding — real added complexity for a few
meters. Instead: route the exposed section through PVC electrical conduit,
silicone-sealed at the top and bottom where it meets the wall, but with
the lowest point left able to weep/drain rather than fully sealed, so
trapped moisture doesn't pool against the cable. Also reseal the actual
wall penetration holes (the old phone-cable holes) on both floors while
doing this — as much a water path as the visible run.

Wiring standard: T568B both ends — no crossover cables needed, every NIC
since the early 2000s auto-negotiates (Auto-MDI/MDIX).

### Second node

A 2013 MacBook Pro (Retina, 13"), dual-core i5 2.4GHz, 8GB RAM, running Ubuntu
Server headless. It has no built-in Ethernet port, so it connects through a
USB-to-Gigabit-Ethernet adapter. Deployed 2026-12-16; see
[`second-node.md`](second-node.md) for its role and setup.

## Open Questions

- **VLAN segmentation:** none currently — flat network. Deliberately
  deferred; VLANs are listed as Phase 6 (Continuous Improvement) territory
  in `roadmap.md`, not a Phase 1 or Phase 2 concern.
- **Switch and wired backhaul:** whether either has been installed is not
  recorded here yet.

## DNS: AdGuard Home

Network-wide DNS filtering and local DNS resolution for homelab services
(e.g. `portainer.home` → `192.168.68.110`). Deployed on the Dell in Phase 2,
with a second copy on the Mac since December 2026. The Deco hands out both
addresses, in this order:

1. `192.168.68.110`, AdGuard on the Dell
2. `192.168.68.114`, AdGuard on the Mac

Devices choose for themselves which of the two to ask, so either may answer at
any time. **The two copies don't sync.** Any change, such as a new `.home` name
or a blocklist, has to be made on both, or devices will get different answers
depending on which one they asked. See `services/adguard/README.md` for
configuration details.

## Port Map

The canonical list of what's listening on which port, and on which node — kept
in exactly one place rather than duplicated as a full table in ten separate
service READMEs, which is how it was done through 2026-08-22. That
pattern had already drifted by the time it was noticed during a
documentation review: several README copies still listed FlareSolverr
after it was retired, one was missing Byparr entirely, and no two
copies had the same row count. Each service's own README now states
only its own port and links back here instead of re-copying the whole
table.

State as of 2026-12-17. "Stopped" means not started since the Dell moved to
Ubuntu; the media services are expected back on the Dell (see
[`roadmap.md`](roadmap.md)).

| Port | Service | Node | State |
|---|---|---|---|
| 53 | AdGuard Home (DNS) | Both | Running |
| 443 | Caddy | Mac | Running (moved from the Dell on 2026-12-18) |
| 445 | SMB | Dell | Unknown since the move to Ubuntu |
| 3000 | AdGuard Home (web UI) | Both | Running |
| 3001 | Uptime Kuma | Mac | Running (the Dell's old copy is stopped) |
| 3002 | Grafana | Mac | Running (moved from the Dell on 2026-12-18) |
| 5055 | Seerr | Dell | Stopped |
| 7878 | Radarr (the 4K copy) | Dell | Running |
| 7879 | Radarr 1080p | Dell | Running |
| 7889 | Trailarr | Dell | Stopped |
| 8080 | cAdvisor | Both | Running |
| 8095 | Music Assistant (web UI) | Mac | New (2026-12-21) |
| 8096 | Jellyfin | Dell | Stopped |
| 8097 | SFTPGo (public web client, via Newt) | Dell | Running |
| 8098 | SFTPGo admin and API | Dell | Running, `127.0.0.1` only (SSH tunnel) |
| 8099 | Combined library (webhook) | Dell | Running |
| 8123 | Home Assistant | Mac | Running (moved from the Dell on 2026-12-18) |
| 8192 | Byparr | Dell | Stopped |
| 8282 | Decypharr | Dell | Stopped |
| 8989 | Sonarr (the 4K copy) | Dell | Running |
| 8990 | Sonarr 1080p | Dell | Running |
| 9090 | Prometheus | Mac | Running (moved from the Dell on 2026-12-18) |
| 9100 | node-exporter | Both | Running |
| 9443 | Portainer | Dell | Running |
| 9696 | Prowlarr | Dell | Stopped |
| 9898 | Backrest | Dell | Running |

Not every port answers from everywhere. On the Dell:

- **Prometheus, cAdvisor and node-exporter** are blocked by the host firewall
  for other machines, except the Mac.
- **Backrest** currently accepts connections only from the Dell itself.

Not listed: **Prefetcharr** (Dell, stopped; headless, exposes nothing) and
**Tailscale** (Dell, running; a VPN daemon, not a LAN-reachable web/API port —
see "Server Reachability" above for how it's actually reached).
