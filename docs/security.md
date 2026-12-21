# Security of the Public Services

What the internet can reach, what stops it, and how that was tested. The goal
is one sentence: **nobody who breaks into a public service should be able to
reach anything else in the house.** Everything below serves that.

For how the pieces are built, see [`vps.md`](vps.md).

## What Is Public

| Address | Service | Where it runs |
|---|---|---|
| `pangolin.<domain>` | Pangolin dashboard and API | The VPS |
| `files.<domain>` | SFTPGo web client | The Dell, through Newt |
| `jellyfin.<domain>` | Jellyfin | The Dell, through Newt |

Only TCP 80 and 443 answer on the VPS, plus the UDP ports of the tunnel
(51820, 21820) and HTTP/3 (443). Nothing else is open: SSH is reachable over
Tailscale only.

## The Layers, Outside In

Each layer assumes the one before it has already failed.

1. **Vultr firewall** (outside the VPS): only 80, 443 and the tunnel's UDP ports.
2. **Host firewall (`ufw`)**: SSH on `tailscale0` only. Docker publishes ports around `ufw`, so this is a second layer for everything except the published ports.
3. **Traefik**: HTTPS only (TLS 1.2 and 1.3, strong suites only), HSTS and the other security headers on every site, no `Server` header, and no certificate for names it doesn't serve.
4. **CrowdSec**: reads Traefik's access log and also runs a web application firewall (virtual patching and generic rules). Scanners, known-exploit probes and brute-forcers are banned (HTTP 403) for 4 hours, longer for repeat offenders. The community blocklist is on.
5. **The apps' own login protection**: Pangolin rate-limits logins (429 after 15 tries), SFTPGo bans an address after about 8 failures, Jellyfin locks an account after repeated failures, and CrowdSec's login brute-force scenarios sit on top, including one for slow guessing.
6. **The tunnel is one-way and narrow.** The VPS can't start a connection to the house. Newt on the Mac reaches the Dell's ports 8096 and 8097 and nothing else, enforced by the Mac's firewall, so **even if Pangolin or the VPS were fully taken over, nothing else in the house can be reached through it.** Tested, see below.
7. **The Dell**: port 8097 answers only to the Mac, the media drive is mounted read-only, and SFTPGo runs with no privileges and a read-only root.

The home connection's public address is kept on CrowdSec's allowlist (by
[`newt-allowlist.sh`](../services/pangolin/newt-allowlist.sh), every 10
minutes), so a ban can never cut Newt off and take every service down.

## Tests Run on 2026-12-21

All from outside, against the live services.

| Test | Result |
|---|---|
| Full TCP scan, all 65,535 ports | Only 80 and 443 open |
| UDP probe of common ports | Inconclusive by nature: every port reads "open or filtered" behind a firewall that drops silently. The Vultr rules and `ss` on the VPS are the real evidence |
| TLS configuration | TLS 1.2 and 1.3 only, no old protocols. TLS 1.2 still offered CBC suites until the change that came with this document |
| Unknown subdomain, bare IP | 404, with Traefik's default certificate until `sniStrict` |
| Admin, setup and API-docs pages of SFTPGo | 404 from the internet. The admin account is refused from the internet even with the right password |
| Pangolin integration API (port 3003) | Not reachable from the internet |
| Jellyfin admin, setup, user list | All need a login. The login screen lists no users |
| Brute force against Pangolin, 30 wrong logins | Blocked with 429 after 15 |
| Brute force against SFTPGo, 25 wrong logins | Banned after 8 |
| Brute force against Jellyfin, 15 wrong logins | Not throttled by the app for an unknown user. CrowdSec bans five failures in 10 seconds, and the slow-guessing scenario covers the rest |
| What if the VPS or Pangolin were taken over? | A resource was created pointing at the router, Home Assistant, Portainer, SSH on both machines, and the Mac host. **All timed out.** Only the Dell's 8096 and 8097 answered |
| Does CrowdSec really block? | A banned address got HTTP 403. A "captcha" decision also gets 403 (no captcha provider is set), so scanners are blocked, not challenged |
| Does an allowlist beat a ban? | Yes (checked, because the Newt safety net depends on it) |
| Known-vulnerability scan (Nuclei, about 24,000 requests, 72% of its templates before it was interrupted) | Nothing found above informational |
| Software inside the images (Trivy) | No critical flaws. High ones: operating-system packages in the base images, .NET runtime 10.0.14 in Jellyfin 12.4, and Go standard-library versions in SFTPGo and Gerbil. All wait on the projects to rebuild with newer runtimes. Renovate proposes the update when they do |
| The internet found the VPS within hours | CrowdSec had already caught several scanners from cloud hosts and one probe for a known CVE |

## Findings, and What Was Done

| Finding | Action |
|---|---|
| Security headers only on the dashboard | Applied to every site at the entrypoint |
| `Server: SFTPGo/2.8.0` and `Kestrel` visible | Removed |
| TLS 1.2 offered CBC cipher suites | Only GCM and ChaCha20 now |
| Default certificate served to unknown names | `sniStrict` |
| Jellyfin guessing wasn't slowed down | Slow brute-force scenario, plus escalating ban lengths |
| A ban could cut off Newt | Home address allowlist, refreshed from the WireGuard peer |
| Jellyfin shows its version at `/System/Info/Public` | Left: the apps need that endpoint |
| Known flaws in the runtimes inside Jellyfin, SFTPGo, Gerbil | Weekly image scan (`.github/workflows/image-scan.yml`) fails only on a critical flaw with a fix. The rest wait for upstream |

## Still Open

Needs a decision, because it touches firewalls or SSH:

- **Stop the public-facing containers on the Dell reaching the rest of the house.** If Jellyfin or SFTPGo were exploited, they could today connect to the Dell's other services (Portainer) and to the LAN. An outbound rule on the Dell would stop that.
- **Tighten SSH on the VPS**: turn off X11 and TCP forwarding, three tries instead of six. SSH already can't be reached from the internet.
- **A leftover account on the VPS** (`linuxuser`, from the hosting provider's setup) has a locked password and no keys, but is still in the `sudo` and `lxd` groups.
- **Jellyfin runs as root** inside its container.
- **Two-factor login** for the SFTPGo accounts, and "allow remote access" switched off for Jellyfin's administrator account, so the administrator can only log in from inside the house.
- **Gerbil's extra capability** (`SYS_MODULE`) can probably be dropped.

## Running the Checks Again

```bash
PUBLIC_DOMAIN=<your domain> scripts/public-exposure-check/check.sh
```

Every check prints PASS or FAIL. The port scan needs Docker (skip with
`NO_SCAN=1`). Run it after any change to Traefik, CrowdSec or the firewalls.

For a deeper scan, Nuclei can be run from a machine with Docker:

```bash
docker run --rm --memory 1500m -v "$PWD:/work" projectdiscovery/nuclei:latest -l /work/targets.txt \
  -t http/cves/2025 -t http/exposures -t http/misconfiguration \
  -etags dos,fuzz,bruteforce,intrusive,default-login -rl 15 -c 8
```

This sends tens of thousands of requests and **will trip CrowdSec, and could
ban the address Newt connects from.** Allow your own address first:
`docker exec crowdsec cscli allowlists create test -d "temporary"`, then
`cscli allowlists add test <your address> -e 2h`, and delete the list
afterwards. Give Nuclei 1.5 GB of memory: at 700 MB it thrashes.
