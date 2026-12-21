# Caddy

**Runs on:** the Mac (second node), since 2026-12-18. It moved there from the
Dell so that the `.home` names for the Mac's services keep working when the
Dell is down.

A single reverse proxy terminating HTTPS for `.home` services on the LAN,
so browsers stop warning "connection is not secure" when visiting them.
Not the Phase 6 reverse-proxy/TLS item from `docs/roadmap.md` — that was
scoped around a publicly-trusted certificate for a real, owned domain
(explored and deliberately not taken; see "Why Not a Public Certificate"
below). This is a smaller, LAN-only tool pulled forward ahead of that
phase to solve one specific, narrower problem.

## The Problem This Solves, and the One It Doesn't

`portainer.home`, `adguard.home`, etc. are AdGuard DNS rewrites
(`services/adguard/README.md`) — free to create, but not real domain
names, so no public certificate authority will ever issue a trusted
certificate for them. Every one of these services showing its own
self-signed certificate is what triggers the browser warning.

This setup makes that warning disappear **on this household's own
devices only** — anywhere the private CA below has been explicitly
installed. It does not make these services trustworthy to a stranger's
browser, a friend's phone, or anything else outside this household. That
distinction is the entire reason this is the right-sized tool: nothing
here needed to be publicly reachable or verifiable, so nothing here is.

## Why Not a Public Certificate (mkcert, Not Caddy + a Real Domain)

Seriously considered and stepped back from: buying a domain, hosting its
DNS at a provider Caddy can drive via the ACME DNS-01 challenge (so no
port-forwarding is needed to prove domain ownership), and letting Caddy
mint a real, publicly-trusted wildcard certificate.

Stepped back from this for two reasons, surfaced while actually pricing
it out:

1. **The domain available to reuse is a live business email domain**,
   with active mail/DKIM/SPF/CalDAV records at its current registrar.
   That registrar has no ACME DNS-01 plugin support in either Caddy's or
   `lego`'s provider lists (checked directly against both), so getting
   DNS-01 working would have meant migrating that domain's DNS hosting
   elsewhere entirely -- a real risk to live email for a problem that
   doesn't need it solved that way.
2. **The actual ask was narrower than "publicly trusted everywhere."**
   Nothing here needs to be verifiable by a device outside this
   household. A private CA is the correct-sized tool for "stop warning
   *me*," not a public one.

**[`mkcert`](https://github.com/FiloSottile/mkcert)** is the standard tool
for exactly this: it generates a private Certificate Authority and
installs its root into your own device's trust store (the OS Keychain,
plus Firefox-based browsers' own separate store -- *if* a prerequisite
package is already present, see "Firefox-Family Browsers" below, learned
the hard way) with one command. Any certificate it then issues is trusted
by that device specifically, with zero ongoing cost and zero risk to
anything else the domain touches -- because no real domain is involved at
all.

**The trade-off, named plainly:** this cert is trusted only on devices
where the CA root has been installed. Your own Mac/phone: yes. A
friend's device on your WiFi: still sees a warning, same as before. Fine
for the actual goal here; revisit with the real-domain approach later if
that ever changes.

## Why a Reverse Proxy, Not Per-Service TLS Config

Considered configuring each service's own built-in HTTPS support
individually instead of fronting everything with one proxy. Ruled out
once real per-service quirks surfaced:

- **AdGuard Home bundles web-UI HTTPS with actually running a public
  DNS-over-HTTPS/TLS/QUIC server** -- one "Encryption" toggle, one
  certificate, and it's not clearly documented whether the DNS-encryption
  listener ports can be disabled independently of the web UI's HTTPS.
  `services/adguard/README.md` already documents "Settings → Encryption:
  leave disabled" as a deliberate call tied to the no-WAN-exposure
  principle -- not something to risk undoing for a cosmetic browser fix.
- **Jellyfin requires the certificate bundled as a PFX/PKCS12 file**, not
  the PEM cert+key pair `mkcert` produces directly.
- **Uptime Kuma has no built-in custom-certificate support at all.**

One proxy in front, terminating TLS once and forwarding plain HTTP
internally, sidesteps every one of these -- every service's own settings
stay exactly as already documented, forever, regardless of what
TLS-related quirks the next service added here turns out to have.

## Cross-Container Networking: LAN IP, Not Container Name

Same rule already established for Prowlarr/Radarr/Decypharr
(`services/radarr/README.md`): every service in this repo is an
independent `docker compose` project with no shared Docker network, so
Caddy reaches other services via a machine's LAN IP, never `localhost` or a
container name: `192.168.68.110` for a service on the Dell, and
`192.168.68.114` for one on the Mac, even though Caddy runs there too.

The DNS side doesn't change when a service moves: both AdGuards answer every
`.home` name with the Mac's address (one `*.home` DNS rewrite each), where
Caddy runs. Only the address in `config/Caddyfile` changes. The Dell's
firewall lets the Mac reach Backrest on 9898, which Caddy needs.

## Port: 443, Deliberately Not 80

Only `443` is published. `80` is not -- when this was set up, ZimaOS's own
dashboard owned port 80 on this host (the conflict behind the "Known Gotcha"
in `services/adguard/README.md`), so Caddy didn't attempt to claim it. ZimaOS
is gone and no service uses port 80 now, so a redirect is possible, but hasn't
been built.
No HTTP→HTTPS redirect exists as a result; visiting a service over plain
`http://` with its port number still reaches it directly and unencrypted,
exactly as it did before Caddy existed. That's an accepted gap, not an oversight -- the goal here was adding a trusted HTTPS path,
not removing the existing HTTP one.

This also means URLs change shape slightly from the original ask:
`https://adguard.home:3000/` becomes **`https://adguard.home/`** (no
port -- 443 is HTTPS's default, so browsers omit it). AdGuard's own
`:3000` HTTP endpoint keeps working unchanged alongside it.

No conflict with Tailscale Funnel's own use of "port 443"
(`services/tailscale/README.md`) -- Funnel binds the tailnet-facing
interface (`network_mode: host`, but scoped to the `tailscale0`
interface), while Caddy publishes 443 on the normal LAN-facing interface.
Different interfaces, same port number, no collision.

## Container User: Root — Same Shape as AdGuard's Port-53 Case

Binding `443` (see above) is a privileged port (<1024), which traditionally
requires root or the `CAP_NET_BIND_SERVICE` capability regardless of
`/DATA` permission concerns -- the same structural reason AdGuard runs
root for port 53 (`services/adguard/README.md`). Caddy's own maintainers
have been explicit about this being a deliberate call, not an oversight:
a non-root image is possible via `CAP_NET_BIND_SERVICE`, but `setcap`
doesn't reliably work inside a container, and the project's own
cost-benefit analysis favored the simpler root default over the extra
complexity for most deployments. Consistent with that upstream reasoning
rather than a project-specific judgment call here.

## Prerequisite: Generate and Trust the Local CA (once, on each device)

Done once already on Ruan's own Mac (2026-08-01; his everyday computer, not
the second node) via:

```bash
brew install mkcert
mkcert -install   # prompts for Keychain/admin password -- run in a real
                   # terminal, not scriptable
```

Repeat `mkcert -install` on any other device that should stop seeing the
warning (each device trusts the CA independently; there's no way around
installing it per-device, since that's the whole point of a *private* CA).

## Generate the Certificate

Also done on Ruan's own Mac, not a server -- the CA's private key should stay
on as few machines as possible, so only the resulting leaf certificate
and key (not the CA itself) get copied to the server.

**First attempt used a wildcard (`mkcert "*.home" "home"`) and it does
not work in practice** -- not just the theoretical caveat mkcert prints
at generation time, but a confirmed real failure: `curl`, Safari, and
Zen all rejected `*.home` for `adguard.home` with `SSL: no alternative
certificate subject name matches target host name`. Many TLS stacks
(this one included) treat a wildcard directly under a single-label base
domain like `.home` the same as `*.com` -- structurally indistinguishable
from wildcarding an entire TLD, so it's rejected regardless of `.home`
not being on the real public suffix list. Confirmed via macOS Keychain's
own `security verify-cert` (chain trusted fine) versus `curl -v` against
the real hostname (hostname match failed) -- the CA trust was never the
problem, the wildcard's SAN was.

**What actually works: list every hostname explicitly**, one shared cert
covering all of them:

```bash
mkcert -cert-file home-services.pem -key-file home-services-key.pem \
  adguard.home
# add more names to the same command as more services get fronted, e.g.:
#   mkcert -cert-file home-services.pem -key-file home-services-key.pem \
#     adguard.home portainer.home grafana.home
```

Named `home-services.*` rather than after any one service, since the same
file is meant to be regenerated with a growing hostname list over time --
**there's no way to add a name to an existing cert, only regenerate it
with the full list** each time a service is added. More manual than the
wildcard idea would have been, but the wildcard idea didn't work.

## Deploy

```bash
mkdir -p /DATA/AppData/caddy/{certs,data}
# copy the two files generated above -- e.g. from Ruan's own Mac:
#   scp home-services.pem home-services-key.pem \
#     ruan@192.168.68.110:/DATA/AppData/caddy/certs/
cd /DATA/Infrastructure/homelab/services/caddy
docker compose up -d
```

## Public Names at Home (Split DNS)

`jellyfin.<domain>` points at the VPS on the public internet. At home, both
AdGuards rewrite it to the Mac, and Caddy passes it straight to the Dell, so a
device keeps one server address and its traffic stays on the LAN. A VPN, a
custom DNS setting or iCloud Private Relay skips AdGuard and goes via the VPS.

Caddy needs a publicly trusted certificate for that name. It can't use the
usual HTTP challenge (the public record points at the VPS), so it uses the DNS
challenge through Cloudflare, with a module added in the `Dockerfile`. This
only concerns the dedicated public domain; the `.home` names still use mkcert.

**Status:** live since 2026-12-22. Setup, in this order, for a rebuild:

1. Add the domain to Cloudflare. Copy every existing record, all **DNS only**
   (grey cloud): proxying would send video through Cloudflare, which its terms
   restrict. Turn DNSSEC off at the registrar, change the nameservers, wait for
   Cloudflare to show the domain as active, then turn DNSSEC on again there.
2. Create an API token with Zone, DNS, Edit on that one zone.
3. Copy `.env.example` to `.env` in this folder, fill it in, `chmod 600 .env`.
4. Only then merge and deploy. Without the two values the deploy stops.
5. Add the rewrite `jellyfin.<domain>` to `192.168.68.114` in both AdGuards.

Check from a device at home that Jellyfin's dashboard (Devices) shows its
`192.168.68.x` address.

Test from a computer at home (the first prints `192.168.68.114`):

```bash
curl -s -o /dev/null -w '%{remote_ip}\n' https://jellyfin.<domain>/health
docker logs caddy 2>&1 | grep -i 'certificate obtained'
```

The certificate renews by itself. Building the image compiles Caddy, which took
about 14 minutes on the Mac with a load above 15, so expect that on the first
deploy of each new Caddy version. The running container keeps serving until the
new one is built.

To back out, delete the rewrite in both AdGuards: devices go via the VPS again.

## Adding Another Service

Two steps, not one -- regenerate the shared cert with the new hostname
added to the list (see "Generate the Certificate" above), re-copy both
files to `/DATA/AppData/caddy/certs/` (overwriting the old ones), *then*
append a block to `config/Caddyfile`:

```caddyfile
portainer.home {
  tls /certs/home-services.pem /certs/home-services-key.pem
  reverse_proxy 192.168.68.110:9443
}
```

Use the LAN IP of the machine the service runs on. Then
`docker compose restart caddy` to pick up both changes.

The name also has to exist in both AdGuards (see
[`services/adguard/README.md`](../adguard/README.md#adding-a-home-name)).

## Firefox-Family Browsers (Zen, Firefox itself): a Separate Trust Store

Confirmed the hard way: Firefox and Firefox-based browsers (Zen here)
**do not use the OS Keychain** -- they keep their own certificate store
per-profile, and `mkcert -install` only reaches it if the `nss` package
(`certutil`) was already installed at the time. If not, `mkcert -install`
silently succeeds for Keychain-based browsers (Safari, Chrome) and skips
Firefox-based ones with no error -- worth knowing before assuming a
"trusted" CA covers every browser on a device.

Fix, per Firefox-based browser:

```bash
brew install nss
```

Then find that browser's actual active profile directory -- check
`profiles.ini` inside its Application Support folder for a `Locked=1`
`Install...` section, which names the real default profile (a plain
`Default=1` flag elsewhere in the same file can be stale/misleading) --
and add the CA to it directly:

```bash
CAROOT=$(mkcert -CAROOT)
certutil -A -n "mkcert local CA" -t "C,," -i "$CAROOT/rootCA.pem" \
  -d "sql:/path/to/that/profile"
```

Requires a full quit and reopen of the browser to take effect, not just
closing the window.

## Pilot: AdGuard — confirmed working (2026-08-01)

`adguard.home` was the first service fronted by this proxy, per the
original ask ("rather than `http://adguard.home:3000/`, I want
`https://adguard.home/` with no browser warning"). Took two real fixes
beyond the initial deploy to get there -- the wildcard-cert failure and
the Firefox/Zen separate-trust-store gap, both above -- confirmed clean
in both Safari and Zen after both were resolved. Deliberately kept to one
service until both of those were understood, rather than batching several
in front of an unproven mechanism.

## Full Rollout — All Existing `.home` Names (2026-08-01)

Once the pilot confirmed clean, extended to every hostname already
present in AdGuard's DNS rewrites at the time (`server.home`,
`portainer.home`, `uptime.home`, `adguard.home`, `grafana.home`,
`backrest.home`, `jellyfin.home`, `decypharr.home`, `prowlarr.home`,
`radarr.home`, `sonarr.home`, `seerr.home`, `home-assistant.home`) — see
`config/Caddyfile` for the full list, ports cross-checked against each
service's own README rather than assumed. One exception worth naming:
`server.home` was never a service tracked in this repo -- it was ZimaOS's
own dashboard on port 80. The dashboard went away with ZimaOS, so the block
was removed from the Caddyfile in December 2026. The certificate may still
list the name, which is harmless; leave it out next time it's regenerated.

The names of services that aren't running (Jellyfin, Decypharr, Prowlarr,
Radarr, Sonarr, Seerr) return an error from Caddy until those services are
back on the Dell.

**Jellyfin already has its own remote-access story via Tailscale Funnel**
(`services/tailscale/README.md`) -- `jellyfin.home` here is a separate,
purely local convenience (no browser warning on the home LAN) and doesn't
change or replace that; the two solve different problems (local cosmetic
fix vs. actual remote access for friends) and don't conflict.

Not yet fronted, deliberately: Byparr, cAdvisor, Prometheus,
node-exporter -- none of these have an AdGuard `.home` rewrite today,
being admin/API-only surfaces nobody browses to directly. Add them the
same way (regenerate the cert with the new name, add a Caddyfile block)
if that ever changes.

## Known Issue: Home Assistant 400s on Its Own Trusted-Proxy Check

`home-assistant.home` returned `400 Bad Request` even with a correctly
routed Caddyfile block -- not a Caddy problem, Home Assistant's own
`http` integration rejects requests carrying forwarded-proxy headers
(which Caddy adds) unless the proxy's source IP is explicitly
allow-listed in HA's `configuration.yaml` (`/DATA/AppData/home-assistant/
config/configuration.yaml`, not tracked in this repo):

```yaml
http:
  use_x_forwarded_for: true
  trusted_proxies:
    - 192.168.0.2
```

**That IP is not `192.168.68.110`, and guessing it wrong looks identical
to not having fixed it at all** -- confirmed only via
`docker logs home-assistant | grep -i proxy`, which names the actual
rejected source IP directly. The reason it's not the host's LAN address:
Caddy's compose file doesn't use `network_mode: host` (unlike Tailscale
and Home Assistant), so it runs on Docker's normal per-project bridge
network. Hairpin NAT (source IP rewritten to the host's own LAN address)
only applies when a bridge-networked container reaches something that's
genuinely external to the host; since HA is *also* bound directly to this
same host's network stack via `network_mode: host`, the connection never
really "leaves," and HA sees Caddy's own bridge-internal IP instead.

This IP is Docker's auto-assigned address for Caddy's container, not
something explicitly chosen -- stable in practice (a single-container
compose network, nothing else competing for addresses), but not
guaranteed permanent (a full `docker compose down` + `up` recreating the
network, rather than `restart`, could in principle reassign it). If HA
starts 400ing again after an unrelated Caddy change, re-run the same
`docker logs` check before assuming the fix regressed some other way.

**Caddy and Home Assistant both run on the Mac (since 2026-12-18).** Home
Assistant sees requests coming from Caddy's Docker network, so
`trusted_proxies` includes `172.16.0.0/12`, which covers Docker's networks.
It also still lists `192.168.68.110`, from when Caddy ran on the Dell.

**The setting no longer lives in `configuration.yaml`.** Home Assistant moved
its `http` settings into `config/.storage/http`, where `trusted_proxies` is a
JSON list. Edit it only while Home Assistant is stopped, or it may be
overwritten.
