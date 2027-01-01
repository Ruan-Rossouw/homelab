// All settings come from the environment, so nothing private is in the repo.
const env = process.env;
const list = (v) => (v || "").split(",").map((s) => s.trim()).filter(Boolean);

export const config = {
  // Two listeners, two audiences. The LAN one serves everything (admin routes
  // still need the token). The public one is what Pangolin points at and can
  // only ever answer the glance routes, whatever a visitor asks for.
  lanPort: Number(env.HUB_LAN_PORT || 8180),
  publicPort: Number(env.HUB_PUBLIC_PORT || 8181),
  // Off unless HUB_PUBLIC_ADMIN=1: lets the public listener also answer the
  // admin page and its data. Pangolin's login stays in front, and the admin
  // token is still required for every admin call.
  publicAdmin: env.HUB_PUBLIC_ADMIN === "1",
  haUrl: env.HA_URL || "http://192.168.68.114:8123",
  haToken: env.HA_TOKEN || "",
  prometheusUrl: env.PROMETHEUS_URL || "http://192.168.68.114:9090",
  // Docker sockets behind a locked-down proxy, "name=url" pairs.
  dockerHosts: list(env.DOCKER_HOSTS || "mac=http://docker-proxy:2375"),
  // Bearer tokens for the guards that need one, "name=token" pairs.
  dockerTokens: list(env.DOCKER_TOKENS),
  // "name=ip" pairs: how Prometheus labels each machine's exporters.
  machines: list(env.HUB_MACHINES || "mac=192.168.68.114,dell=192.168.68.110"),
  // Fixture mode only: pin the clock (ISO time) so screenshots stay identical.
  fixtureNow: env.HUB_FIXTURE_NOW ? Date.parse(env.HUB_FIXTURE_NOW) : null,
  adminToken: env.HUB_ADMIN_TOKEN || "",
  // The Notion page Claude Duet reads (see server/status-page.js). Off if unset.
  notionToken: env.NOTION_TOKEN || "",
  notionStatusPage: env.NOTION_STATUS_PAGE || "",
  // Extra names the tablet routes answer to (see hostAllowed in policy.js).
  allowedHosts: list(env.HUB_ALLOWED_HOSTS),
  fixtures: env.HUB_FIXTURES === "1", // tests only: serve canned data, no HA
  webDir: env.HUB_WEB_DIR || new URL("../dist/", import.meta.url).pathname,
  // The wall-panel card's settings: same entity ids the HA dashboard uses.
  panelConfig: new URL("../panel.json", import.meta.url).pathname,
};
