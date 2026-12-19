# Newt

**Runs on:** the Mac (second node).

The home end of the tunnel to [Pangolin](../pangolin/README.md) on the VPS.
Newt makes an outbound WireGuard connection to the VPS and relays requests
from it to services on the home network. It needs no open port on the router,
which is the only way in when the connection is behind CGNAT.

## What It Does and Doesn't Reach

Newt reaches the targets that resources in Pangolin point to, by LAN address:

| Resource | Target | Machine |
|---|---|---|
| File Browser | `192.168.68.110:8097` | The Dell |
| Jellyfin (later) | `192.168.68.110:8096` | The Dell |

It follows the same rule as Caddy: reach other services by the host's LAN IP
and published port, never by container name. Newt itself runs on its own
Docker bridge network (`newt_newt`), which can reach the LAN through NAT, subject
to the firewall rule below.

**Home Assistant is not published through this**, by choice. SMB is not
either: see [`docs/vps.md`](../../docs/vps.md#what-is-deliberately-not-published).

### The Trust This Creates

The instruction for which targets to reach comes from the VPS. Whoever
controls Pangolin controls what Newt connects to, so a compromised VPS could
point Newt at any address the Mac can reach, not just the two above. Ways to
shrink that, in order of effort:

1. **Keep the VPS small and locked down** (see `docs/vps.md`). This is the main
   defence.
2. **Limit what the Mac lets Newt reach.** Newt runs on its own fixed Docker
   network (`br-newt`, `172.30.30.0/24`, in `compose.yml`). The script in
   [`scripts/second-node-firewall/`](../../scripts/second-node-firewall/homelab-newt-firewall)
   puts rules on that network's traffic: only `192.168.68.110` on ports 8096
   and 8097 and the public internet, with every other private address and the
   Mac itself dropped. That turns "anything on the LAN" into "two ports". It is
   installed by hand (step 7 in [`docs/vps.md`](../../docs/vps.md)) and has to
   be in place **before Newt is started**. It was tested in a throwaway
   container, not yet on the live Mac. On the Dell, port 8097 is closed to
   everything but the Mac in the same step.

## Container Privileges

None beyond the defaults: no extra capabilities, no host networking. It runs
as root inside its container, which the image doesn't offer a way around, with
`no-new-privileges`, a 128 MB memory limit and a process limit.

## Deploy

Newt isn't on the Mac's auto-deploy list yet. The Mac has no age key, and this
service can't start without its secret. Deploy by hand until that is settled:

1. In Pangolin's dashboard, create a **site** of type Newt. Copy the ID and
   secret, which are shown once.
2. On the Mac:

   ```bash
   cd /DATA/Infrastructure/homelab/services/newt
   cp .env.example .env     # fill in the endpoint, ID and secret
   docker compose up -d
   docker compose logs -f newt   # it should say it connected
   ```

3. The site shows **online** in the dashboard.

Create the resources (File Browser, Jellyfin) in the dashboard afterwards.

To add Newt to auto-deploy later, give the Mac the age key (or decide to keep
`.env` there by hand), then add `newt` to the `mac` list in
`scripts/second-node-deploy/deploy.sh`.

## When It Is Down

Everything published through Pangolin stops answering. Nothing at home notices.
Uptime Kuma should watch the public URLs, so this shows up as an alert. See
[`docs/vps.md`](../../docs/vps.md#monitoring).
