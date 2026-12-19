# The VPS

This document answers: **what's set up by hand on the VPS, and how do we
rebuild it?** For the services that run on it, see
[`services/pangolin/README.md`](../services/pangolin/README.md). For the home
machines, see [`primary-node.md`](primary-node.md) and
[`second-node.md`](second-node.md).

**Status: planned, not built.** This describes the setup agreed on 2026-12-18,
updated on 2026-12-19 with real prices, the Mac firewall rule and a
step-by-step order. Nothing here has been run yet. Each step is written so it can be checked off,
and anything that turns out different should be corrected here.

## Tonight: the Short Version

Everything below is written to be followed in order, on your own. **Nothing
is ordered until step 1, and nothing but Pangolin's own login page is public
until step 9.** Plan on two
to three hours the first time. Stop at any step: nothing earlier depends on
what comes later.

What you need before starting:

- A card for Vultr (about US$10 a month, see [Cost](#monthly-cost)).
- The domain, at domains.co.za, and its login. If you don't have one yet,
  register it first (a `.co.za` is R99 the first year, R119 to renew).
- A free Cloudflare account, and a free Vultr account, both with two-factor
  authentication.
- Your SSH public key (`~/.ssh/id_ed25519.pub` on the workstation).
- The password manager open, to store: the VPS's address, the Pangolin admin
  login, `NEWT_ID` and `NEWT_SECRET`, and the `.env` values.
- Tailscale's admin console open in a browser (step 4).

The order, and what you end with:

| Step | What | You end with |
|---|---|---|
| 1 to 2 | Order the VPS, set the Vultr firewall | A server that only answers on 80, 443, 51820, 21820 and SSH |
| 3 | Lock down the host | Key-only login as your own user, Docker installed |
| DNS | Cloudflare and domains.co.za | `pangolin.<domain>` and `*.<domain>` pointing at the VPS |
| 4 | Tailscale on the VPS, close SSH | SSH only over the tailnet |
| 5 to 6 | Secrets, Pangolin stage 1 | The dashboard, with two-factor on |
| 7 | **Home firewall rules** (Dell and Mac) | Newt can reach only the Dell's ports 8096 and 8097 |
| 8 | Newt on the Mac | The site shows online |
| 9 | Test with a dummy folder | A checked list, from a phone off the Wi-Fi |
| 10 to 11 | CrowdSec, the real folder | The finished setup |
| 12 | Later: Jellyfin, retire Funnel | Not tonight |

**Do the DNS section before step 6**, because the installer needs the name to
resolve to the VPS to get certificates.

## Monthly Cost

Prices checked on 2026-12-19. Rand figures use US$1 = R17.75 (the day's rate,
from open.er-api.com), so they move with the exchange rate. The domain's price
is in rand, converted the other way.

| Item | US$ / month | R / month | Source and notes |
|---|---|---|---|
| Vultr Cloud Compute 2 GB, Johannesburg | 10.00 | 177.50 | Vultr's plan list. 2 TB of transfer included. Tax may be added at checkout (see below). |
| Domain, `.co.za` | 0.56 | 9.92 | R119 a year to renew (R99 the first year), VAT included, domains.co.za |
| Cloudflare DNS | 0 | 0 | Free plan, DNS only |
| Let's Encrypt certificates | 0 | 0 | |
| Pangolin Enterprise licence | 0 | 0 | Free for personal use. Whether its single sign-on part is included is still unchecked, see below. |
| Tailscale | 0 | 0 | Already in use, free personal plan |
| **Total with a `.co.za`** | **about 10.60** | **about 187** | |

Cheaper or dearer than that:

- **If Vultr adds South African VAT (15%)** to the server: about US$11.50, or
  R204, plus the domain: **R214 a month**. That is the realistic ceiling. The
  plan list doesn't say whether tax is added, so look at the total on the order
  page *before paying*.
- **A `.com` instead of `.co.za`**: R319 a year, R26.60 a month, so about
  R204 (R231 with VAT on the server).
- **Vultr's automatic backups**: optional, about a fifth of the plan price
  (roughly US$2, R35). Not counted. The nightly copy of Pangolin's database
  to its own Backblaze bucket (see [Backup](#backup)) costs a few cents.
- **Transfer past 2 TB** is billed per GB by Vultr (check the rate in the
  console). Only traffic leaving the VPS counts. File Browser use is
  tiny. Jellyfin is the one that could matter: a 1080p stream is 2 to 4 GB an
  hour, so 2 TB is roughly 500 to 1,000 hours of viewing a month, and the home
  upload link (100 Mbps) limits you first.
- **Regular vs High Frequency**: High Frequency 2 GB (faster CPU and disk) is
  US$12 with the same 2 TB. Not needed here.
- **A free trial or credit** from Vultr, if offered, would cover the first
  months. Not counted.

The whole thing, about **R190 to R215 a month (US$10.60 to US$12)**, is the
only new running cost: nothing at home changes.

## Role

A small rented server in Johannesburg (Vultr, Cloud Compute). It exists
because the home connection is behind CGNAT: nothing on the internet can reach
the house, so something with a public address has to sit in the middle. It runs
[Pangolin](../services/pangolin/README.md) and nothing else, and it is the only
machine in this setup that is reachable from the internet.

It is **the third machine, but not a third node.** It has no part in the home
machines' recovery, DNS or monitoring, and nothing runs on it that the home
network depends on. A rented machine behind a tunnel can't share a quiet local
network with the other two, so it doesn't help the case for Kubernetes or
Proxmox in [`roadmap.md`](roadmap.md).

**The VPS's address and the real domain name aren't written in this repo.** It
is public. They live in the password manager and in the VPS's own `.env`.
Examples here use `example.com`.

### What Is Deliberately Not Published

- **Home Assistant.** It has its own remote access, and a login page on the
  internet is the riskiest thing this could carry.
- **SMB.** SMB over the internet is heavily attacked, many ISPs block it, and
  Pangolin's raw TCP resources are switched off (`allow_raw_resources`). Outside
  the house, files go through File Browser; inside, SMB stays on the LAN and
  Tailscale.
- **Every admin page**: Portainer, Grafana, Backrest, Uptime Kuma, AdGuard. They
  stay on the LAN and Tailscale.

Published, once built: Pangolin's own dashboard (it has to be, to log in to),
File Browser, and later Jellyfin.

## Choices

| Choice | Decision | Why |
|---|---|---|
| Provider and place | Vultr, Johannesburg | A South African region with hourly billing, so it can be tested and thrown away. Most visitors are expected to be in South Africa, so traffic shouldn't detour through Europe. |
| Size | Cloud Compute "Regular", 1 vCPU, 2 GB RAM, 55 GB disk: **US$10/month, 2 TB transfer/month** | Pangolin, Gerbil, Traefik and CrowdSec. **Vultr doesn't offer its 1 GB plan in Johannesburg** (it is US$5 elsewhere), so 2 GB is the smallest choice there. Prices read from Vultr's own plan list (their public API) on 2026-12-19. Vultr's pricing page refused automated access, so confirm the same price at checkout. |
| System | Ubuntu LTS, the newest Vultr offers | Same family as the home machines |
| Cloudflare | **DNS only**, no proxy | The free plan's terms restrict streaming media through the proxy, it caps uploads at 100 MB, and it puts a third party in the path. It can be switched on per hostname later. |
| Certificates | Let's Encrypt, HTTP challenge, per hostname | No DNS API token on the VPS |
| Hosting | Self-hosted Pangolin, not Pangolin Cloud | Own the path and the data. Pangolin Cloud remains a fallback. |

## Domain and DNS

A separate domain from the business email domain. It stays registered at
domains.co.za. Only its **nameservers** move to a free Cloudflare account, so
the registrar doesn't need to support anything special. Do this right after
step 1, once Vultr shows the server's address, and before step 6.

1. Add the domain to Cloudflare and note its two nameservers.
2. At domains.co.za, replace the nameservers with Cloudflare's.
3. In Cloudflare, with the proxy **off** (grey cloud) on every record:
   - `A  pangolin  →  <VPS IPv4>`
   - `A  *  →  <VPS IPv4>`, so every resource name resolves without a record
     each. An unknown name gets a 404 from Traefik.
   - `CAA  0 issue "letsencrypt.org"`, so no other authority may issue
     certificates for the domain.
4. Turn on **DNSSEC** in Cloudflare and add the DS record at domains.co.za.
5. Two-factor authentication on the Cloudflare account and on Vultr.

No Cloudflare API token ever goes on the VPS.

## Building the VPS

Do these in order. Each step ends with something that can be checked.

### 1. Create it

- Vultr: Cloud Compute, Johannesburg, the 2 GB plan, IPv4 on, no IPv6 for now.
- Add the SSH public key at creation. No password login.
- Optional: Vultr's automatic backups. They cost extra and are not a
  substitute for the backup below.

### 2. Firewall

Create a **Vultr firewall group** and attach it. This is the real gate:
Docker publishes ports around the host firewall, so `ufw` alone would not stop
access to a published container port.

| Protocol | Port | From | For |
|---|---|---|---|
| TCP | 80 | Anywhere | Certificate challenge, redirect to HTTPS |
| TCP and UDP | 443 | Anywhere | HTTPS (UDP for HTTP/3) |
| UDP | 51820 | Anywhere | WireGuard from Newt |
| UDP | 21820 | Anywhere | Hole-punching |
| TCP | 22 | Anywhere, **temporarily** | Until Tailscale works. Then removed |

Nothing else. The Vultr firewall also has to be told about IPv6 if it's on.

### 3. The host

```bash
# As root on first login, create your own user and lock root and passwords out.
adduser ruan && usermod -aG sudo ruan
# copy your authorised key to /home/ruan/.ssh/authorized_keys, then:
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config
systemctl restart ssh

apt-get update && apt-get -y upgrade
apt-get -y install unattended-upgrades git curl
dpkg-reconfigure -plow unattended-upgrades
```

Check by logging in as `ruan` with the key from a **second terminal** before
closing the first. Then install Docker from Docker's own apt repository (the
Ubuntu package is older), and:

```bash
sudo mkdir -p /DATA/Infrastructure /DATA/AppData
sudo chown ruan: /DATA/Infrastructure
cd /DATA/Infrastructure && git clone https://github.com/Ruan-Rossouw/homelab.git
```

The repo is public, so the clone needs no credentials.

### 4. Tailscale, and close SSH

SSH is reachable only over the tailnet, because the home connection has no
stable public address to allow-list.

1. In the admin console, add `tag:vps` to `tagOwners` and create an auth key
   for that tag.
2. On the VPS: install Tailscale from its apt repository, then
   `sudo tailscale up --authkey=<key> --hostname=homelab-vps`.
   **Do not** accept subnet routes or advertise any.
3. Add the policy below, then check that you can reach the VPS over
   Tailscale from the workstation and phone.
4. **Only then** remove the SSH rule from the Vultr firewall group. Vultr's web
   console is the way back in if this goes wrong.

The policy is edited only in the admin console (see
[`services/tailscale/README.md`](../services/tailscale/README.md#acl-policy-scoped-2026-07-26)).
Compare against the current policy, don't paste this over it:

```json
"tagOwners": { "tag:vps": ["<tailnet-owner-email>"] },
"grants": [
  { "src": ["autogroup:member"], "dst": ["tag:vps"], "ip": ["tcp:22"] }
]
```

The point is the **absence** of anything the other way: `tag:vps` is the
source of no grant, so a compromised VPS can't open connections to the Dell,
the Mac, or the home LAN subnet route over Tailscale. Check this in the admin
console's access-rules preview for `tag:vps` after adding it.

### 5. Secrets on the VPS

**Decision: keep `.env` on the VPS by hand, with the values in the password
manager, and don't put the age key on this machine.** The VPS is the one
machine exposed to the internet. The age private key decrypts every secret in
the repo, so it stays on the workstation. The cost is that
`services/pangolin/secrets.enc.env` isn't created, and a rebuild means
pasting two values back in from the password manager.

### 6. Pangolin, stage 1

Follow [`services/pangolin/README.md`](../services/pangolin/README.md#stage-1-pangolin-without-crowdsec).
Turn on two-factor authentication on the admin account before anything else.

### 7. Home firewall rules (before Newt connects)

Two small rules at home, so that a compromised VPS can't use Newt to reach the
rest of the house. They are the reason Newt may be connected at all, so do them
**before step 8**. Both are firewall changes: read them, then run them.

**On the Dell: File Browser's port reachable from the Mac only.** The Dell's
`/usr/local/sbin/homelab-restrict-ports` blocks the monitoring ports from the
LAN, but doesn't know about 8097. In its `start)` branch, after the three
`add` lines, add:

```sh
    # File Browser (8097): only the Mac, where Newt runs, may reach it.
    # Docker rewrites the port to 80 before this chain sees it, so match the original.
    iptables  -w -A HOMELAB-FWD -p tcp -m conntrack --ctorigdstport 8097 ! -s "$MONITOR_IP" -j DROP
    iptables  -w -A HOMELAB-IN  -p tcp --dport 8097 ! -s "$MONITOR_IP" -j DROP
    ip6tables -w -A HOMELAB-IN  -p tcp --dport 8097 -j DROP
```

Then `sudo systemctl restart homelab-restrict-ports`. Check from the workstation
(not the Mac) that `curl -m 5 http://192.168.68.110:8097` **times out**, and
from the Mac that it answers once File Browser is running. Port 8096 (Jellyfin)
stays open to the LAN on purpose: TVs and phones use it.

**On the Mac: Newt can reach only the Dell's 8096 and 8097.** The rule is in
[`scripts/second-node-firewall/`](../scripts/second-node-firewall/homelab-newt-firewall)
and works on Newt's own fixed network (`172.30.30.0/24`, bridge `br-newt`, set
in `services/newt/compose.yml`). It allows replies, the Dell's two ports and
the public internet (the way to the VPS), and drops every other private
address (the rest of the LAN, the tailnet, other containers) and the Mac
itself. It was tested in a throwaway container: it installs twice without
duplicating anything, and `stop` removes it completely. It has not yet run
against the live Mac.

```bash
cd /DATA/Infrastructure/homelab
sudo install -m 755 scripts/second-node-firewall/homelab-newt-firewall /usr/local/sbin/
sudo install -m 644 scripts/second-node-firewall/homelab-newt-firewall.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now homelab-newt-firewall
sudo iptables -S HOMELAB-NEWT-FWD     # should list the rules
```

The proof comes in step 8, once Newt runs:

```bash
# A throwaway container on Newt's own network, so it is treated exactly like Newt:
T="docker run --rm --network newt_newt alpine:3 wget -qO- -T 3"
$T http://192.168.68.1 ; echo "router exit: $?"        # must fail
$T http://192.168.68.114:8123 ; echo "HA exit: $?"     # must fail
$T http://192.168.68.110:8097 | head -c 100            # must answer
```

If the last one fails with File Browser running, the rule is too tight:
`sudo systemctl stop homelab-newt-firewall` undoes it, and nothing else changes.

### 8. Newt on the Mac

Follow [`services/newt/README.md`](../services/newt/README.md#deploy). The site
should show online in Pangolin's dashboard. Then run the three checks at the end
of step 7.

### 9. Test before real use

Publish something harmless first: File Browser on a **test folder** with one
dummy file, not the media folder. Check, from a phone **off the home Wi-Fi**:

- [ ] The HTTPS page loads with a valid certificate
- [ ] A wrong password fails, and repeated failures do not lock out the
      dashboard for you
- [ ] A share link with a password and an expiry works, and stops working after
      the expiry
- [ ] Stopping Newt on the Mac takes the page down, and starting it brings it
      back
- [ ] `docker compose ps` on the VPS shows everything healthy

### 10. CrowdSec

Follow [`services/pangolin/README.md`](../services/pangolin/README.md#stage-2-crowdsec).
Repeat the checks above, and check that the dashboard still loads: a wrong key
blocks every request.

### 11. Point File Browser at the real folder

Set `SHARE_DIR` in `services/file-browser/.env` to the exact folder, recreate
the container, and check it can read it (see its README). Then create the first
share link or account. **The folder is Ruan's choice**; the proposal and why
are in [`services/file-browser/README.md`](../services/file-browser/README.md#choosing-the-folder-to-share).

### 12. Retire Funnel for Jellyfin, later

When Jellyfin is back on the Dell and published through Pangolin, remove the
Tailscale Funnel setup (see
[`services/tailscale/README.md`](../services/tailscale/README.md#funnel-scoped-public-access-for-jellyfin-added-2026-08-01))
so there is one public path, not two. Streaming video through the tunnel
uses the VPS's monthly transfer allowance.

## Publishing a Resource

In Pangolin's dashboard: Resources, add a resource, choose the site (the Mac's
Newt), give it a name under the base domain, and set the target to the LAN
address and port. Then:

- **File Browser**: `192.168.68.110:8097`. Leave Pangolin's own login **off**
  for this resource, so a non-technical person sees only File Browser's login or
  the share-link page.
- **Jellyfin** (later): `192.168.68.110:8096`, and also without Pangolin's
  login, since the mobile and TV apps can't do it. Jellyfin's own login is then
  the only gate, as it was with Funnel.
- Anything with no login of its own **must** keep Pangolin's login on.

Turning a resource off in the dashboard, or stopping Newt on the Mac, takes it
offline at once. That is the kill switch.

## Firewall

Two layers, and the outer one is the one that counts:

1. **The Vultr firewall group**, in front of the machine. It sees traffic
   before Docker does.
2. **The host's `ufw`**, as a second line: default deny incoming, allow SSH
   only on `tailscale0`. It does **not** govern Docker-published ports (80,
   443, 51820, 21820), so don't rely on it for those.

## Monitoring

- **Uptime Kuma on the Mac**: HTTPS checks for the dashboard and every published
  resource, with certificate-expiry warnings. A resource going down is how Newt
  or the tunnel failing shows up.
- **Limit:** Uptime Kuma runs at home, so a failure of the home internet takes
  the checks down with it. A check that runs outside the house would fix that,
  as the second node's heartbeat does for the Mac. Not built.
- **On the VPS:** Traefik's JSON access log is at
  `/DATA/AppData/pangolin/config/traefik/logs/`, and after stage 2
  `docker exec crowdsec cscli decisions list` shows who is blocked.
- **Not yet built:** metrics from the VPS in Prometheus. That needs the Mac on
  Tailscale first.

## Updates

- **The operating system** patches itself (`unattended-upgrades`). Reboot when
  `/var/run/reboot-required` appears.
- **Pangolin, Gerbil, Traefik, CrowdSec, Newt, File Browser**: Renovate opens
  a PR for each version bump. Read the release notes, merge, then on the VPS
  `git pull` and `docker compose up -d`.
- **The two Traefik plugins (Badger, the CrowdSec bouncer)** are versioned in
  `config/traefik/*.tpl`, not in Compose, so Renovate does not see them. Check
  them when Pangolin is upgraded.
- **The auto-deploy script doesn't run here.** It only knows the home machines
  and it requires a clean, pre-arranged `.env`. Deploying to the VPS is a
  deliberate manual step, which is acceptable for the one machine exposed to
  the internet.

## Backup

**Not built.** What would be lost and how bad it is:

| What | Where | If lost |
|---|---|---|
| Users, sites, resources, Newt credentials | `/DATA/AppData/pangolin/config/db/` | Recreate the admin account, site and resources in the dashboard, and give the Mac's Newt the new ID and secret. About half an hour. Every issued share link is separate and lives in File Browser, so they survive. |
| Gerbil's WireGuard key | `config/key` | Regenerated. Newt reconnects |
| Certificates | `config/letsencrypt/acme.json` | Re-issued. Mind Let's Encrypt's rate limits if rebuilt repeatedly |
| `.env` | `/DATA/Infrastructure/homelab/services/pangolin/.env` | Paste back from the password manager |

The plan, once the setup works: a nightly restic copy of
`/DATA/AppData/pangolin/config/db/` to its own Backblaze bucket, matching how
the Dell and the Mac back up (see [`backup.md`](backup.md)). Vultr's
automatic backups are the cheaper stopgap.

## Rebuild Order

If the VPS is gone, or has to be replaced (a new address means updating the
`A` records):

1. Create a new VPS and apply steps 1 to 4 above.
2. Clone the repo, put `.env` back from the password manager, run
   `render-config.sh`, and start stage 1.
3. Restore `config/db/` from backup if one exists. If not, create the admin
   account and the site again, and give Newt on the Mac the new ID and secret.
4. Re-create the resources, then stage 2.
5. Update the DNS records if the address changed, and wait for the old
   record's TTL.

See [`disaster-recovery.md`](disaster-recovery.md#losing-the-vps).

## Follow-ups

Things worth doing that aren't done:

- **Back up Pangolin's database** to its own B2 bucket.
- **Keep Pangolin's resources in Git.** Pangolin supports YAML blueprints
  that define resources as code, which would make the setup recoverable
  from this repo alone. Look into it once the first resources exist.
- **Metrics and an outside check** for the VPS.
- **Watch the VPS's monthly transfer** before putting Jellyfin through it.
- **Put the Newt firewall rule under version control on the Mac** by having
  the deploy script install it. For now it is installed by hand (step 7).

## Media Apps and This Plan

The media apps (Jellyfin, Seerr, Sonarr, Radarr, Prowlarr, Decypharr, Byparr,
Trailarr, Prefetcharr) stay on the Dell, next to the drives. Only **Jellyfin**
ever touches this plan, and only as a later resource (`192.168.68.110:8096`,
step 12). Nothing here needs them: File Browser works without them. They also
must not be a reason to hurry: they start once the Dell's internal disk has
gone a week without a fault (see
[`roadmap.md`](roadmap.md)), and Jellyfin is published through
Pangolin only after that. Sonarr, Radarr, Prowlarr, Seerr and the rest are
never published: they are admin pages and stay on the LAN and Tailscale.

## Decisions Still Open

1. **Tailscale: keep or drop?** Recommended: keep it on the Dell only, for your
   own devices, and drop the plan to add the Mac as a second route.
   Pangolin replaces the Jellyfin Funnel, not private remote access: without
   Tailscale the VPS's SSH needs the internet or Vultr's web console, and Home
   Assistant, Grafana, Portainer and SMB are unreachable away from home. This
   guide assumes Tailscale stays (step 4). Dropping it means changing step 4
   first.
2. **`SHARE_DIR`**, the folder File Browser shows. See its README.
3. **Does the free Pangolin licence include single sign-on?** Check at
   app.pangolin.net before relying on it. Share links and File Browser's own
   logins don't need it.
4. **Does Vultr add VAT**, and what is the overage rate per GB? Both only show
   at checkout or in the console.
5. **Is the domain already registered?** This guide assumes it is (R119 a year).
   If not, add R99 now and then R119 a year.
