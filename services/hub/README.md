# Hub

One small web app for the house, with a different face for each audience. It
runs on the Mac, next to Home Assistant, Prometheus and Caddy, so the "are we
on the grid?" answer still works when the Dell is down.

| Page | Audience | Where it is reachable | Login |
|---|---|---|---|
| `/` | Anyone who needs the quick answer (Mieke). Big "On the grid / Power cut", battery, how long it lasts. Installable as a phone app. | LAN and public | Pangolin, in front of the public address |
| `/tablet` | The wall panel. The existing `wall-panel-card`, unchanged, fed by the hub instead of Home Assistant's own frontend. | LAN only | None (same as the panel today); limited to an allowlist of service calls |
| `/admin` | Ruan. House details, machine stats, containers with start, stop and restart. | LAN and Tailscale only | Admin token, entered once per device |

## How it is built

- `server/`: a Node service with **no npm dependencies** (Node's own `http`
  and `WebSocket`). It keeps one connection to Home Assistant, so no browser
  ever holds the Home Assistant token.
- `web/`: plain HTML, CSS and JS for the glance and admin pages.
  `tablet-entry.js` bundles the existing wall-panel card with a small `hass`
  stand-in (`states`, `callService`, `callWS`) that talks to the hub.
- `server/glance.js` reuses the card's own battery-runtime maths
  (`services/home-assistant/custom-cards/src/lib/panel-scene.js`), so the two
  can never disagree.
- `panel.json` is the wall-panel card's entity list, the same as the
  Home Assistant dashboard (`lovelace.wall_panel`).

## Two listeners, on purpose

| Port | For | Answers |
|---|---|---|
| `8180` (LAN) | Caddy (`hub.home`), the tablet, Ruan | Everything; admin routes still need the token |
| `8181` (public) | Pangolin, through Newt | Only `/`, its assets and `/api/glance`. Everything else is a 404, even with the admin token. |

Which routes exist on which port is one table in `server/policy.js`, and
`test/e2e/public.spec.js` checks the public port refuses every admin, tablet
and file-traversal path. Container actions are never reachable from the
internet, so a stolen public login cannot touch Docker.

## Safety around Docker

The hub never sees the Docker socket. `docker-proxy`
(`lscr.io/linuxserver/socket-proxy`) mounts it read-only and only answers
list, start, stop and restart; create, exec, pull, delete, images, volumes
and networks are refused by the proxy itself. It sits on an internal network
that only the hub can reach. On top of that the hub only acts on containers
that exist in the list, never stops `hub`, `docker-proxy`, `newt`, `caddy`,
`tailscale` or `adguard` (restart only), asks for confirmation in the UI,
logs every action with the caller's address, and locks an address out for
five minutes after five wrong admin tokens.

## Tablet: what Home Assistant lets through

The tablet needs no login, so the hub allowlists what it may do
(`TABLET_SERVICES` in `server/policy.js`): the media, speaker, geyser,
timer, to-do and calendar calls the card makes today, and nothing else.
Exact locations (`latitude`, `longitude`) and access tokens are stripped
from the data before it reaches any browser; artwork is fetched through the
hub and only from the artwork paths.

## Set up on the Mac

```bash
cd /DATA/Infrastructure/homelab/services/hub
cp .env.example .env     # fill in HA_TOKEN and HUB_ADMIN_TOKEN, keep it private
docker compose up -d --build
```

Use a Home Assistant token from a dedicated user rather than an
administrator's. `HUB_ADMIN_TOKEN` can be any long random string
(`openssl rand -hex 24`). Auto-deploy (`scripts/second-node-deploy`) rebuilds
the image whenever `services/hub` or the card's source changes.

The Dell's containers appear in the Machines page once it runs its own
docker proxy and the Mac reaches it (`DOCKER_HOSTS=mac=...,dell=...`). That
is a later step, so the page shows the Mac's containers only until then.

## Reaching it on the LAN

Right after deploy: `http://192.168.68.114:8180` (page `/`, `/tablet`,
`/admin`). The friendly name `https://hub.home` works once Ruan has added
`hub.home` to the mkcert certificate (see `services/caddy/README.md`,
"Adding Another Service"). The wall panel's APK still points at the Home
Assistant dashboard; to switch it, change `kiosk_url` in
`devices/frameo-wall-panel/app/res/values/strings.xml` to
`https://hub.home/tablet`, rebuild and reinstall the APK over USB.

## Going public (not done yet)

Needs Ruan's approval, because it changes the firewall and the public
attack surface:

1. Allow Newt to reach the Mac's port `8181` in
   `scripts/second-node-firewall/homelab-newt-firewall`.
2. Add a Pangolin resource that points at `8181`, with **Pangolin login
   required** for everyone, and the existing CrowdSec protections.
3. Run `scripts/public-exposure-check/check.sh` and confirm `/admin`,
   `/tablet` and `/api/machines` are refused from outside.

## Tests

```bash
npm ci
npm test                    # unit tests: policy, glance maths, Docker safety
npm run build && npm run e2e   # the device matrix
```

The e2e run covers 12 device profiles (small phone to MacBook and the wall
panel's 1280x800), three browser engines, and every grid state. Per view and
per device it checks: no sideways scrolling, tap targets of at least 44 px,
accessibility (axe), and a screenshot compared with the baseline in
`test/__screenshots__/`. Baselines are made in the same Playwright container
image CI uses, so they match:

```bash
docker run --rm --ipc=host -v "$PWD/../..":/repo -w /repo/services/hub \
  mcr.microsoft.com/playwright:v1.66.1-noble \
  sh -c "npm run build && npx playwright test --update-snapshots"
```

In CI, every pull request uploads a `gallery` artifact with one screenshot
per device, view and state, so a change can be looked at on every device
without opening any of them.

Emulation is not a real iPhone: it does not reproduce every Safari quirk, nor
the Frameo's old WebView. Look at a real phone before a big visual change.
