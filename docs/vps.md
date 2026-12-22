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

- A card for Vultr (US$11.50 a month with VAT, see [Cost](#monthly-cost)), and
  the two checks in [Checks to Do Before Ordering](#checks-to-do-before-ordering).
- The domain (already registered), and its login at domains.co.za.
- A free Cloudflare account, and a free Vultr account, both with two-factor
  authentication.
- Your SSH public key (`~/.ssh/id_ed25519.pub` on the workstation).
- The password manager open, to store: the VPS's address, the Pangolin admin
  login, `NEWT_ID` and `NEWT_SECRET`, and the `.env` values.
- Tailscale's admin console open in a browser (step 4). The Tailscale plan is in
  [Tailscale on the Mac](#tailscale-on-the-mac-instead-of-the-dell).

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
| Vultr Cloud Compute 2 GB, London | 11.50 | 204.13 | US$10 plus Vultr's 15% South African VAT (confirmed in Vultr's docs). 2 TB of transfer included. Invoiced in US dollars, so your bank may add a foreign-currency fee. |
| Domain, `.co.za` (already registered) | 0.56 | 9.92 | R119 a year to renew, VAT included, domains.co.za |
| Cloudflare DNS | 0 | 0 | Free plan, DNS only |
| Let's Encrypt certificates | 0 | 0 | |
| Pangolin (Community edition) | 0 | 0 | Free and open source. No licence key needed, see check A. |
| Tailscale | 0 | 0 | Free personal plan, moving to the Mac |
| **Total** | **about 12.06** | **about 214** | |

Other things that move it:

- **A `.com` instead of `.co.za`** would add about R17 a month, but the domain is
  already registered, so this is only for reference.
- **Vultr's automatic backups**: optional, about a fifth of the plan price
  (roughly US$2, R35). Not counted. The nightly copy of Pangolin's database
  to its own Backblaze bucket (see [Backup](#backup)) costs a few cents.
- **Transfer past 2 TB** costs US$0.01 per GB (about R0.18, plus VAT). Only
  traffic leaving the VPS counts. SFTPGo use is
  tiny. Jellyfin is the one that could matter: a 1080p stream is 2 to 4 GB an
  hour, so 2 TB is roughly 500 to 1,000 hours of viewing a month, and the home
  upload link (100 Mbps) limits you first.
- **Regular vs High Frequency**: High Frequency 2 GB (faster CPU and disk) is
  US$12 with the same 2 TB. Not needed here.

The whole thing, about **R214 a month (US$12.06)**, is the only new running
cost: nothing at home changes.

## Role

A small rented server in London (Vultr, Cloud Compute), chosen because
Johannesburg had no shared-CPU plans in stock on 2026-12-21 (see
[Moving the server to another region](#moving-the-server-to-another-region)). It exists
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
  the house, files go through SFTPGo; inside, SMB stays on the LAN and
  Tailscale.
- **Every admin page**: Portainer, Grafana, Backrest, Uptime Kuma, AdGuard. They
  stay on the LAN and Tailscale.

Published, once built: Pangolin's own dashboard (it has to be, to log in to),
SFTPGo, and later Jellyfin.

## Choices

| Choice | Decision | Why |
|---|---|---|
| Provider and place | Vultr, **London** for now; Johannesburg when it has stock | Johannesburg is the better place, since most visitors are in South Africa, but on 2026-12-21 Vultr had no shared-CPU plans there (checked through its availability list). London is the closest region with the plan in stock, about 150 to 200 ms further from South Africa. Billing is hourly, so a move costs cents. |
| Size | Cloud Compute "Regular", 1 vCPU, 2 GB RAM, 55 GB disk: **US$10/month (US$11.50 with South African VAT), 2 TB transfer/month** | Pangolin, Gerbil, Traefik and CrowdSec. **Vultr doesn't offer its 1 GB plan in Johannesburg** (it is US$5 elsewhere), so 2 GB is the smallest choice there. Prices read from Vultr's own plan list (their public API) on 2026-12-19. Vultr's pricing page refused automated access, so confirm the same price at checkout. |
| System | Ubuntu LTS, the newest Vultr offers | Same family as the home machines |
| Cloudflare | **DNS only**, no proxy | The free plan's terms restrict streaming media through the proxy, it caps uploads at 100 MB, and it puts a third party in the path. It can be switched on per hostname later. |
| Certificates | Let's Encrypt, HTTP challenge, per hostname | No DNS API token on the VPS |
| Hosting | Self-hosted Pangolin, not Pangolin Cloud | Own the path and the data. Pangolin Cloud remains a fallback. |

## Domain and DNS

A separate domain from the business email domain, **already registered** at
domains.co.za. What is left is to say where it points. Do this right after
step 1, once Vultr shows the server's address, and before step 6.

**Simpler option:** if domains.co.za's DNS editor can add a wildcard `A` record
(`*`) and a `CAA` record, add the three records below there and skip Cloudflare.
The steps that follow are then just step 3 (and step 5 for the registrar login).
The cost is no DNSSEC and one fewer account to protect, which is fine for
tonight and can change later. If it can't, use Cloudflare as follows: only the
domain's **nameservers** move to a free Cloudflare account.

1. Add the domain to Cloudflare and note its two nameservers.
2. At domains.co.za, replace the nameservers with Cloudflare's.
3. In Cloudflare, with the proxy **off** (grey cloud) on every record, and a
   **TTL of 5 minutes** (300 seconds), so a later move to another server takes
   effect in minutes:
   - `A  pangolin  →  <VPS IPv4>`
   - `A  *  →  <VPS IPv4>`, so every resource name resolves without a record
     each. An unknown name gets a 404 from Traefik.
   - `CAA  0 issue "letsencrypt.org"`, so no other authority may issue
     certificates for the domain.
4. Turn on **DNSSEC** in Cloudflare and add the DS record at domains.co.za.
5. Two-factor authentication on the Cloudflare account and on Vultr.

No Cloudflare API token ever goes on the VPS.

**Where DNS is now:** Cloudflare, every record DNS only, since 2026-12-22.
At home, `jellyfin.<domain>` is answered locally: see
[split DNS](../services/caddy/README.md#public-names-at-home-split-dns).

## Building the VPS

Do these in order. Each step ends with something that can be checked.

### 1. Create it

- Vultr: Cloud Compute, **London** (Johannesburg if it has stock), the 2 GB plan, IPv4 on, no IPv6 for now.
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
   **Do not** accept subnet routes or advertise any. Then run
   `sudo tailscale set --accept-dns=false`: otherwise Tailscale rewrites
   `resolv.conf` to its own resolver, which has no upstream here, and the
   VPS stops resolving names such as github.com.
3. Add the policy below, then check that you can reach the VPS over
   Tailscale from the workstation and phone.
4. On the VPS, make the host firewall match: `ufw allow in on tailscale0 to
   any port 22 proto tcp`, with SSH not allowed on any other interface. Test
   that public SSH times out.
5. **Only then** remove the SSH rule from the Vultr firewall group. Vultr's web
   console is the way back in if this goes wrong.

**From the Mac:** the Mac's Tailscale runs in userspace mode (a container,
no `tailscale0` device), so the host's `ssh` can't reach tailnet addresses
directly. Use a ProxyCommand through the container:
`ssh -o ProxyCommand="docker exec -i tailscale tailscale nc %h %p" ruan@<tailnet-ip>`.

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

**On the Dell: SFTPGo's port reachable from the Mac only.** The Dell's
`/usr/local/sbin/homelab-restrict-ports` blocks the monitoring ports from the
LAN, but doesn't know about 8097. In its `start)` branch, after the three
`add` lines, add:

```sh
    # SFTPGo (8097): only the Mac, where Newt runs, may reach it.
    # Docker rewrites the port to 80 before this chain sees it, so match the original.
    iptables  -w -A HOMELAB-FWD -p tcp -m conntrack --ctorigdstport 8097 ! -s "$MONITOR_IP" -j DROP
    iptables  -w -A HOMELAB-IN  -p tcp --dport 8097 ! -s "$MONITOR_IP" -j DROP
    ip6tables -w -A HOMELAB-IN  -p tcp --dport 8097 -j DROP
```

Then `sudo systemctl restart homelab-restrict-ports`. Check from the workstation
(not the Mac) that `curl -m 5 http://192.168.68.110:8097` **times out**, and
from the Mac that it answers once SFTPGo is running. Port 8096 (Jellyfin)
stays open to the LAN on purpose: TVs and phones use it.

**On the Mac: Newt can reach only the Dell's 8096 and 8097, and the Mac's 8181
(the Hub's public glance page, added 2026-12-21).** The rule is in
[`scripts/second-node-firewall/`](../scripts/second-node-firewall/homelab-newt-firewall)
and works on Newt's own fixed network (`172.30.30.0/24`, bridge `br-newt`, set
in `services/newt/compose.yml`). It allows replies, the Dell's two ports, the
Mac's port 8181 and the public internet (the way to the VPS), and drops every
other private address (the rest of the LAN, the tailnet, other containers)
and the rest of the Mac. Port 8180, the Hub's LAN side with the tablet and
admin pages, stays out of reach of Newt. It was tested in a throwaway container: it installs twice without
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

After the Hub's port was added, also check that only the glance side answers
(run from a throwaway container on Newt's network, as above):

```bash
$T http://192.168.68.114:8181/api/health ; echo "hub public exit: $?"   # must answer
$T http://192.168.68.114:8180/api/health ; echo "hub LAN exit: $?"      # must fail
$T http://192.168.68.114:8123 ; echo "HA exit: $?"                      # must fail
```

If the last one fails with SFTPGo running, the rule is too tight:
`sudo systemctl stop homelab-newt-firewall` undoes it, and nothing else changes.

### 8. Newt on the Mac

Follow [`services/newt/README.md`](../services/newt/README.md#deploy). The site
should show online in Pangolin's dashboard. Then run the three checks at the end
of step 7.

### 9. Test before real use

(The first app was File Browser. It was replaced by SFTPGo on 2026-12-21 after
File Browser's repository was archived with ten advisories left unpatched. See
[`services/sftpgo/README.md`](../services/sftpgo/README.md#why-sftpgo).)

Publish something harmless first: SFTPGo on a **test folder** with one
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
blocks every request. First run on 2026-12-21: it worked as written, and
`cscli bouncers list` showed a recent pull.

Also check, from a private window, that a published resource goes straight to
the app's own login. If it redirects to the Pangolin login, the resource's
platform SSO is still on, and share links would be unusable for people who
have no Pangolin account.

### 11. Point SFTPGo at the real folder

`SHARE_DIR` in `services/sftpgo/.env` is `/DATA/Media`, mounted read-only.
Create each person's account as described in
[`services/sftpgo/README.md`](../services/sftpgo/README.md#accounts), and
**log in as each to check that they see only what they should**. Done on
2026-12-21 for the first two accounts, both with the whole folder.

### 12. Jellyfin through Pangolin, then retire Funnel

**Published 2026-12-21** as a second resource (`jellyfin.<your domain>`,
target `192.168.68.110:8096` through the `home-mac` site, Pangolin's login
off). One setting on the Dell was needed: Jellyfin's `KnownProxies` in
`/DATA/AppData/jellyfin/config/config/network.xml` holds `192.168.68.114` (the
Mac, where Newt runs), then restart Jellyfin. Without it Jellyfin sees every
visitor as the Mac's LAN address and treats them as local, which skips its
remote-access limits. Check in Jellyfin's dashboard (Devices) that a login over
mobile data shows the phone's public address.

The Funnel was switched off on 2026-12-21 (`tailscale serve reset` on the Dell),
after the new address was tested on a phone. The old Funnel setup is described
in
[`services/tailscale/README.md`](../services/tailscale/README.md#funnel-scoped-public-access-for-jellyfin-added-2026-08-01),
so there is now one public path, not two. Streaming video through the tunnel
uses the VPS's monthly transfer allowance.

## Publishing a Resource

In Pangolin's dashboard: Resources, add a resource, choose the site (the Mac's
Newt), give it a name under the base domain, and set the target to the LAN
address and port. Then:

- **SFTPGo**: `192.168.68.110:8097`. Leave Pangolin's own login **off**
  for this resource, so a non-technical person sees only SFTPGo's login or
  the share-link page. (If Pangolin's login is on, share links stop working for
  people who have no Pangolin account.)
- **Jellyfin**: `192.168.68.110:8096`, and also without Pangolin's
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
- **Pangolin, Gerbil, Traefik, CrowdSec, Newt, SFTPGo**: Renovate opens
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

**Built 2026-12-21.** The Mac pulls a snapshot of the VPS every night at about
01:30, and the Mac's own nightly restic job (about 02:00, see
[`backup.md`](backup.md)) then carries it to Backblaze B2 with everything else
in `/DATA/AppData`. The VPS holds **no cloud credentials**: the Mac reaches in
over Tailscale SSH, never the other way round, so a compromised VPS can't
touch the backups.

| What | Where on the VPS | If lost without a backup |
|---|---|---|
| Users, sites, resources, Newt credentials | `config/db/db.sqlite` | Recreate the admin account, site and resources, and give Newt a new ID and secret. About half an hour |
| `.env` (holds `SERVER_SECRET`, which decrypts the database) | `services/pangolin/.env` | Paste back from the password manager |
| Gerbil's WireGuard key | `config/key` | Regenerated. Newt reconnects |
| Certificates | `config/letsencrypt/acme.json` | Re-issued. Mind Let's Encrypt's rate limits if rebuilt repeatedly |

CrowdSec's data is not saved: it regenerates.

**How it works.** [`scripts/vps-pull-backup/pull.sh`](../scripts/vps-pull-backup/pull.sh)
makes a consistent copy of the database with SQLite's own backup call, streams
it with the other files over SSH, checks the copy opens and passes SQLite's
integrity check, and keeps the newest 7 snapshots in
`/DATA/AppData/vps-backup/<date>/`. It writes
`homelab_vps_pull_backup_*` metrics, and Grafana's **VPS Snapshot Pull
Overdue** alert fires after 26 hours without a good run.

**Install on the Mac** (as the user who owns the VPS key; no sudo):

```bash
mkdir -p ~/.config/homelab ~/.config/systemd/user
echo 'VPS_TAILNET_IP=<the VPS tailnet address>' > ~/.config/homelab/vps-pull-backup.env
chmod 600 ~/.config/homelab/vps-pull-backup.env
cp /DATA/Infrastructure/homelab/scripts/vps-pull-backup/vps-pull-backup.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user start vps-pull-backup.service     # run once now
journalctl --user -u vps-pull-backup -n 5
systemctl --user enable --now vps-pull-backup.timer
```

A failed pull is tried again every 15 minutes, up to 3 more times, so a short
network drop around 01:30 does not leave the night without a snapshot. After
changing the unit files in Git, copy them again and run `systemctl --user daemon-reload`.

The user needs lingering enabled (`loginctl show-user $USER | grep Linger`) so
the timer runs when nobody is logged in.

**Restore** onto a rebuilt VPS (after the [rebuild order](#rebuild-order)): copy
the newest snapshot's files back, `pangolin.env` to
`services/pangolin/.env`, `db/db.sqlite` to `config/db/`, and `key`,
`letsencrypt/` and `traefik/` into `config/`. Then
`./render-config.sh --crowdsec` and `docker compose up -d`. Newt reconnects by
itself when the site's credentials are unchanged.

To also restore from B2 rather than the Mac's disk: `backup.sh restic restore`
of `/data/appdata/vps-backup` (see [`backup.md`](backup.md)).

## Moving the Server to Another Region

Built so a move (London to Johannesburg, say) is a short job, about an hour,
and nothing at home changes:

- **Newt finds the server by name** (`PANGOLIN_ENDPOINT=https://pangolin.<domain>`),
  not by address. When the DNS records point at the new server, Newt reconnects
  by itself.
- **Everything that matters is in one folder**, `/DATA/AppData/pangolin/config/`
  (the database with users, sites and resources, plus the tunnel key). Copy it to
  the new server and the dashboard, the site, the Newt ID and secret and every
  resource come across. Certificates are re-issued.
- **The DNS records have a 5-minute TTL**, so the switch is quick.

To move:

1. Order the new server in the new region and do steps 1 to 4 (firewall, host,
   Tailscale), as for a rebuild.
2. On the old server stop Pangolin (`docker compose down` in
   `services/pangolin`), then copy `/DATA/AppData/pangolin/config/` and `.env`
   to the new server. Over Tailscale: `rsync -a` between the two. The `.env`
   values are also in the password manager.
3. On the new server run `render-config.sh` and `docker compose up -d`, as in
   stage 1. Check the dashboard on the server's address first.
4. Change the two `A` records (`pangolin` and `*`) to the new address.
5. Check that the site shows online, then that SFTPGo answers from a
   phone off the Wi-Fi.
6. Keep the old server stopped for a day. When all is well, destroy it in the
   Vultr console and delete its firewall group. Billing is hourly, so the
   overlap costs cents.

Not needed for a move, but a quick check: Vultr can also copy a server to
another region from a snapshot. That wasn't verified, and the steps above work
without it.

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
step 12). Nothing here needs them: SFTPGo works without them. They also
must not be a reason to hurry: they start once the Dell's internal disk has
gone a week without a fault (see
[`roadmap.md`](roadmap.md)), and Jellyfin is published through
Pangolin only after that. Sonarr, Radarr, Prowlarr, Seerr and the rest are
never published: they are admin pages and stay on the LAN and Tailscale.

## Decisions Made on 2026-12-19

1. **What SFTPGo shows:** the media drive (`/DATA/Media`, read-only), with
   **each person's account limited to the folders they may see**. See
   [SFTPGo's README](../services/sftpgo/README.md)
   for the exact setup and the rules that keep it safe.
2. **Tailscale moves to the Mac, not the Dell.** Reasons and steps are in
   [Tailscale on the Mac](#tailscale-on-the-mac-instead-of-the-dell) below.
3. **The domain is already registered.** Nothing to buy: only the nameserver and
   DNS changes in [Domain and DNS](#domain-and-dns).

## Checks to Do Before Ordering

One thing is still to check, because it needs your account (check B). It costs
nothing. Do it first: the answer can change the plan.

### A. Single sign-on and the Pangolin licence: answered

Checked by Ruan on 2026-12-19 in Pangolin's own feature table: the
**Community edition already supports** server-level identity providers
(OAuth2/OIDC), and automatic provisioning of their users. What it lacks is
**several roles per user**, which this plan doesn't need.

So **the plan runs on the Community image** (`fosrl/pangolin:1.28.3`, as in the
compose file) and **needs no licence key**. A free personal Enterprise key was
obtained, and stays unused in the password manager. Enterprise is the same
database, so moving to it later is a change of image tag (`ee-<version>`) plus
entering the key at `/admin/license` in the Server Admin panel. Do that only if
a feature you actually want turns out to need it. The key is bound to one
server the first time it is activated.

### B. What will Vultr really charge?

Found out on 2026-12-19 from Vultr's own documentation:

- **VAT is charged.** Vultr charges 15% VAT to customers whose tax location is
  South Africa. Invoices are in US dollars only. So the server is
  **US$11.50 a month**, not US$10, and your bank may add a foreign-currency fee.
- **Extra transfer costs US$0.01 per GB** past the plan's allowance, and only
  traffic **leaving** the server counts. The 2 TB allowance for the 2 GB plan
  is Vultr's own plan list.

Do this, before you put in any money:

1. Create the Vultr account (free), turn on two-factor authentication, and set
   your billing address to South Africa under **Billing**.
2. On the billing page, check the **tax location and rate** Vultr shows. It
   should say South Africa, 15%. If it doesn't, fix the address or open a
   support ticket.
3. Start the deploy page (**Deploy**, Cloud Compute, **Regular Performance**,
   London, 2 GB) and read the order summary: the monthly price shown
   there is the one that counts. Don't press Deploy yet if it differs from
   US$10, and stop there if so.
4. Vultr bills by the hour up to the monthly price, so a server destroyed after
   a test costs cents. After the first month, open **Billing, History** and
   compare the invoice with this file.

## Tailscale on the Mac Instead of the Dell

Your decision: Tailscale runs on the Mac only. This also matches the roadmap's
earlier plan for a second route, and it is a good fit:

- The Mac is the stable node: it already runs Home Assistant, Grafana,
  Prometheus, Caddy and Newt, so the things you reach remotely are on it. The
  Dell is the one that froze on 2026-12-16, so a route through the Dell would
  go down with it.
- A subnet route on the Mac reaches the whole home LAN, the Dell and SMB
  included, so nothing is lost by moving it.
- The cost is a single point of failure: **if the Mac is down, there is no
  private way in** and the VPS's SSH is reachable only through Vultr's web
  console. Keep the Dell's Tailscale running until the Mac's works, and decide
  then whether a second route is worth it.

Steps (a separate piece of work, not part of tonight's order):

1. In the Tailscale admin console create an auth key for the Mac, and add a
   tag (for example `tag:home`) for it in `tagOwners`.
2. On the Mac run the existing `services/tailscale` setup with
   `--advertise-routes=192.168.68.0/24`, then approve the route in the admin
   console. Add the Mac to its deploy list only after the first run works.
3. Test from the phone off the Wi-Fi: Home Assistant, Grafana, and a file on the
   Dell over SMB.
4. Only then stop and remove the Tailscale container on the Dell, and remove
   `tailscale` from the Dell's list in `scripts/second-node-deploy/deploy.sh`.
   Its key (which expires on 2027-01-19) then no longer matters.
5. **The Jellyfin Funnel runs on the Dell's Tailscale.** Keep the Dell's
   Tailscale until Jellyfin is published through Pangolin (step 12), then retire
   both together.
6. Update the access policy so `tag:vps` still reaches nothing (see step 4 above)
   and `autogroup:member` can reach the Mac's advertised routes.

Not done yet: no part of this has been run.

## Still Open

1. **The exact price at checkout**: check B above.
2. **Which accounts and folders**: you decide who gets what when SFTPGo is
   set up (step 11).
