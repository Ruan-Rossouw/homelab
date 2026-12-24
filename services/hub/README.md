# Hub

One small web app for the house, with a different face for each audience. It
runs on the Mac, next to Home Assistant, Prometheus and Caddy, so the "are we
on the grid?" answer still works when the Dell is down.

| Page | Audience | Where it is reachable | Login |
|---|---|---|---|
| `/` | Anyone who needs the quick answer (Mieke). Big "On the grid / Power cut", battery, how long it lasts. Installable as a phone app. | LAN and public | Pangolin, in front of the public address |
| `/tablet` | The wall panel. The existing `wall-panel-card`, unchanged, fed by the hub instead of Home Assistant's own frontend. | LAN only | None (same as the panel today); limited to an allowlist of service calls |
| `/admin` | Ruan. House details, machine stats, containers with start, stop and restart. | LAN and Tailscale; also the public address when `HUB_PUBLIC_ADMIN=1` | Admin token, entered once per device (plus the Pangolin login on the public address) |

## How it is built

- `server/`: a Node service with **no npm dependencies** (Node's own `http`
  and `WebSocket`). It keeps one connection to Home Assistant, so no browser
  ever holds the Home Assistant token.
- `web/`: the phone/tablet app is one shell (`index.html`, `app.js`,
  `app.css`) with a glance view and an admin view, plus `sw.js`,
  `manifest.webmanifest`, `icon.svg`, `icons/` and `splash/` (see "Icons and
  splash images"). `/` and `/admin` both serve `index.html`; the app picks its
  view from the path. `tablet-entry.js` bundles the existing wall-panel card with a small `hass`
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
| `8181` (public) | Pangolin, through Newt | `/`, `/api/glance`, `/api/health` and the static files `index.html`, `app.js`, `app.css`, `sw.js`, `manifest.webmanifest`, `icon.svg`, `splash-sizes.json`, and `.png`/`.svg` files under `/icons/` and `/splash/` (`isPublicFile` in `server/policy.js`). With `HUB_PUBLIC_ADMIN=1` (off by default) also `/admin` and its three data routes, which still need the admin token. Everything else, including `/tablet`, `tablet.js` and every `/api/hass/*` route, is a 404. |

`/api/health` (no token) answers `{ ok, ha, admin }`. `admin` is true when
the listener it was asked on serves the admin routes: always on the LAN port,
and on the public port only with `HUB_PUBLIC_ADMIN=1`. The app uses it to
show or hide the admin view.

Static files under `/icons/` and `/splash/` are cached for a day; the shell
files and `sw.js` are `no-cache`.

Which routes exist on which port is one table in `server/policy.js`, and
`test/e2e/public.spec.js` checks the public port refuses every admin, tablet
and file-traversal path. Container actions are never reachable from the
internet, so a stolen public login cannot touch Docker.

## Safety around Docker

The hub never sees the Docker socket. `docker-proxy` is `guard/guard.js`, a
small gate (same image as the hub) that is the only thing mounting the
socket. It forwards exactly three request shapes: list containers, start,
stop or restart a named container, and a health ping. Everything else,
including create, exec, kill, delete, copying files, images, volumes,
networks and host info, gets a `403` from the guard itself, and request
bodies are never forwarded. It sits on an internal network that only the hub
can reach.

This replaced an off-the-shelf socket proxy that was tested on 2026-12-21 and
found to pass exec, create, kill and delete through despite its settings.
`test/guard.test.js` pins the allowed shapes and a long list of refused ones,
and it is worth re-running the refusal check against the live guard after any
change (see "Checking the guard" below).

On top of that the hub only acts on containers that exist in the list, never
stops `hub`, `docker-proxy`, `newt`, `caddy`, `tailscale` or `adguard`
(restart only), asks for confirmation in the UI, logs every action with the
caller's address, and locks an address out for five minutes after five wrong
admin tokens.

### Checking the guard

Only use names that do not exist, so a mistake cannot harm anything; a
refusal is `403`, a pass-through is `400` or `404`:

```bash
docker run --rm --network hub_docker-api node:24-slim node -e "
for (const [m,p] of [['POST','/containers/no-such-xyz/exec'],['POST','/containers/create?name=no-such-xyz'],
  ['DELETE','/containers/no-such-xyz'],['POST','/containers/no-such-xyz/kill'],['GET','/images/json']])
  fetch('http://docker-proxy:2375'+p,{method:m,body:m==='POST'?'{}':undefined}).then(r=>console.log(m,p,r.status))"
```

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

The Dell's containers appear in the Machines page through
`services/docker-guard` on the Dell (same gate, plus a token and a firewall
rule limiting it to the Mac). On the Mac, `.env` then has
`DOCKER_HOSTS=mac=http://docker-proxy:2375,dell=http://192.168.68.110:2375`
and `DOCKER_TOKENS=dell=<token>`.

## Reaching it on the LAN

Right after deploy: `http://192.168.68.114:8180` (page `/`, `/tablet`,
`/admin`). The friendly name `https://hub.home` works once Ruan has added
`hub.home` to the mkcert certificate (see `services/caddy/README.md`,
"Adding Another Service"). The wall panel's APK has `kiosk_url`
`https://hub.home/tablet` (in
`devices/frameo-wall-panel/app/res/values/strings.xml`); rebuild it on the
laptop that holds the mkcert CA and the APK signing key, and install it with
`adb install -r` (network ADB works; pause Home Assistant's Android TV entry
first, as it holds the connection).

## Admin from outside (optional, `HUB_PUBLIC_ADMIN=1`)

Set in `.env` and restart the hub. Two locks then stand in front of the admin
page: the Pangolin login (the resource must stay limited to people you trust
with the admin token) and the admin token itself. Container actions keep the
same limits as on the LAN (start, stop, restart only; `PROTECTED_CONTAINERS`
cannot be stopped) and are logged with the listener they came through.

Things to know:

- The admin UI is part of `app.js`, which the public port always serves (it
  is static code, with no data in it). `HUB_PUBLIC_ADMIN` controls the
  `/admin` path and the data routes: with it off, `/admin`, `/api/house`,
  `/api/machines` and the container routes are 404 on the public port; with
  it on, the data routes answer 401 without the admin token.
- The lockout after five wrong tokens is per source address. Behind Pangolin
  every visitor arrives from Newt's address, so five wrong tries lock the
  admin out for everyone for five minutes. Acceptable for one admin.
- If a second person (for example Mieke) is given access to the same Pangolin
  resource, she gets the admin login page too. Give her a separate, glance-only
  listener instead (a second port, plus a line in the Newt firewall script).
- To turn it off again: set `HUB_PUBLIC_ADMIN=0` and restart. `/admin` and its
  data are then 404 on the public port.

## Going public

Done on 2026-12-21, in this order so nothing is ever open without a login:

1. A Pangolin resource ("Home power", resource 4) with **Pangolin login
   required** and only the Admin role allowed. Mieke needs her own Pangolin
   user (created by Ruan in the dashboard) and access to this resource.
2. Its target is the Mac's port `8181`, which Newt cannot reach until the
   firewall rule in `scripts/second-node-firewall/homelab-newt-firewall`
   is installed on the Mac (needs sudo, see `docs/vps.md`).
3. After installing it, run the three checks in `docs/vps.md` (8181 answers,
   8180 and Home Assistant do not), then
   `scripts/public-exposure-check/check.sh`, and confirm from outside that
   `/admin`, `/tablet` and `/api/machines` are refused and that the glance
   needs a login.

To take it offline again: disable the Pangolin resource, or
`sudo systemctl stop homelab-newt-firewall` (this also closes the Dell paths).

## Icons and splash images

`web/icon.svg`, `web/icons/*.png` (Apple touch icons 120, 152, 167 and 180,
192 and 512 px icons, a maskable 512, a 32 px favicon) and
`web/splash/<W>x<H>.png` (iOS launch images, flat background with the icon
centred at 120 pt) are generated from one SVG design in `tools/make-icons.mjs`.
Do not edit the PNGs by hand. To regenerate, after changing the design or
after the front end adds sizes to `web/splash-sizes.json`:

```bash
mkdir -p /tmp/pw && docker run --rm --ipc=host -m 2g -v "$PWD":/hub -v /tmp/pw:/pw -w /pw \
  mcr.microsoft.com/playwright:v1.66.1-noble sh -c \
  "npm init -y >/dev/null && npm i --no-audit --no-fund @playwright/test@1.66.1 >/dev/null && \
   cd /hub && NODE_PATH=/pw/node_modules node tools/make-icons.mjs"
```

Run it from `services/hub`; the files are written as root, so `chown` them
back afterwards.

## Tests

```bash
npm ci
npm test                    # unit tests: policy, routing (starts the server), glance maths, Docker guard
npm run build && npm run e2e   # the device matrix
```

The e2e run covers 12 device profiles (small phone to MacBook and the wall
panel's 1280x800), three browser engines, and every grid state. Per view and
per device it checks: no sideways scrolling, tap targets of at least 44 px,
accessibility (axe), and a screenshot compared with the baseline in
`test/__screenshots__/`. It also checks the tab bar (phone) and sidebar
(wide), both colour schemes, the install files (manifest, icons, splash
screens, from both listeners), offline start and the glance-only public
listener. Baselines are made in the same Playwright container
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
