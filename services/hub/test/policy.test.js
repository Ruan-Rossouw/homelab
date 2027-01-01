import { test } from "node:test";
import assert from "node:assert/strict";
import { matchRoute, TABLET_SERVICES, TABLET_PROXY, PROTECTED_CONTAINERS } from "../server/policy.js";

test("the public listener only reaches the glance and health routes", () => {
  assert.ok(matchRoute("GET", "/api/glance", "public"));
  assert.ok(matchRoute("GET", "/api/health", "public"));
  for (const [m, p] of [["GET", "/api/house"], ["GET", "/api/machines"], ["GET", "/api/hass/stream"], ["POST", "/api/hass/service"],
    ["POST", "/api/hass/ws"], ["GET", "/api/hass/proxy/api/image_proxy/x"], ["POST", "/api/containers/mac/hub/stop"]]) {
    assert.equal(matchRoute(m, p, "public"), null, `${m} ${p}`);
  }
});

test("admin routes need the token, tablet routes do not", () => {
  assert.equal(matchRoute("GET", "/api/machines", "lan").admin, true);
  assert.equal(matchRoute("GET", "/api/house", "lan").admin, true);
  assert.equal(matchRoute("POST", "/api/containers/mac/radarr/restart", "lan").admin, true);
  assert.equal(matchRoute("GET", "/api/hass/stream", "lan").admin, false);
});

test("container actions are limited to start, stop, restart", () => {
  for (const a of ["rm", "exec", "kill", "pause", "delete"]) assert.equal(matchRoute("POST", `/api/containers/mac/x/${a}`, "lan"), null, a);
  assert.equal(matchRoute("GET", "/api/containers/mac/x/restart", "lan"), null);
});

test("the tablet cannot call dangerous services", () => {
  for (const s of ["homeassistant.restart", "hassio.host_reboot", "shell_command.x", "script.turn_off", "lock.unlock", "alarm_control_panel.alarm_disarm", "cover.open_cover", "automation.trigger"]) {
    assert.equal(TABLET_SERVICES.has(s), false, s);
  }
  assert.ok(TABLET_SERVICES.has("media_player.media_pause"));
});

test("artwork proxy only allows artwork paths", () => {
  assert.ok(TABLET_PROXY.test("/api/media_player_proxy/media_player.x?token=1"));
  assert.equal(TABLET_PROXY.test("/api/states"), false);
  assert.equal(TABLET_PROXY.test("/auth/token"), false);
  assert.equal(TABLET_PROXY.test("/api/config"), false);
});

test("the pieces the app depends on cannot be stopped from it", () => {
  for (const n of ["hub", "docker-proxy", "newt", "caddy"]) assert.ok(PROTECTED_CONTAINERS.has(n));
});

test("public admin is off unless switched on, and never opens the tablet routes", () => {
  for (const [m, p] of [["GET", "/api/house"], ["GET", "/api/machines"], ["POST", "/api/containers/mac/radarr/restart"]]) {
    assert.equal(matchRoute(m, p, "public"), null, `off: ${m} ${p}`);
    assert.equal(matchRoute(m, p, "public", false), null, `off: ${m} ${p}`);
    const r = matchRoute(m, p, "public", true);
    assert.ok(r, `on: ${m} ${p}`);
    assert.equal(r.admin, true, `still needs the token: ${m} ${p}`);
  }
  for (const [m, p] of [["GET", "/api/hass/stream"], ["POST", "/api/hass/service"], ["POST", "/api/hass/ws"], ["GET", "/api/hass/proxy/api/image_proxy/x"]]) {
    assert.equal(matchRoute(m, p, "public", true), null, `tablet route stays LAN only: ${m} ${p}`);
  }
  assert.equal(matchRoute("POST", "/api/containers/mac/x/exec", "public", true), null);
});

test("the public file allowlist matcher", async () => {
  const { isPublicFile, PUBLIC_FILES, PUBLIC_ADMIN_FILES } = await import("../server/policy.js");
  for (const f of ["/", "/index.html", "/app.js", "/app.css", "/manifest.webmanifest", "/sw.js", "/icon.svg", "/splash-sizes.json",
    "/icons/apple-touch-icon.png", "/icons/favicon-32.png", "/splash/1170x2532.png"]) {
    assert.ok(isPublicFile(f, false), `public: ${f}`);
    assert.ok(isPublicFile(f, true), `public (admin on): ${f}`);
  }
  assert.equal(isPublicFile("/admin", false), false);
  assert.equal(isPublicFile("/admin", true), true);
  for (const f of ["/tablet", "/tablet.html", "/tablet.js", "/admin.js", "/admin.html", "/glance.js", "/package.json", "/server/index.js", "/../package.json",
    "/%2e%2e/package.json", "/icons/", "/icons/x.js", "/icons/x.html", "/icons/../server/config.js", "/icons/a/b.png", "/splash/..%2fx.png",
    "/splash/x.png.js", "/icons/.env", "/api/hass/stream", "/fixtures/on-grid.json"]) {
    assert.equal(isPublicFile(f, true), false, `never public: ${f}`);
    assert.equal(isPublicFile(f, false), false, `never public: ${f}`);
  }
  for (const f of [...PUBLIC_FILES, ...PUBLIC_ADMIN_FILES]) assert.ok(!/tablet/.test(f), f);
});

test("health says whether this listener serves the admin routes", async () => {
  const { listenerServesAdmin } = await import("../server/policy.js");
  assert.equal(listenerServesAdmin("lan", false), true);
  assert.equal(listenerServesAdmin("lan", true), true);
  assert.equal(listenerServesAdmin("public", false), false);
  assert.equal(listenerServesAdmin("public", true), true);
});

test("the wall tablet may use the geyser script its buttons call", () => {
  assert.ok(TABLET_SERVICES.has("script.toggle_geyser"));
});

test("geyser verify and switch-off automations are locked, start-on ones are not", async () => {
  const { isLockedAutomation } = await import("../server/policy.js");
  for (const id of ["geyser_schedule_ended_toggle_off", "geyser_schedule_ended_verify_off", "geyser_timer_started_verify_on", "geyser_timer_finished_toggle_off"]) {
    assert.equal(isLockedAutomation(`automation.${id}`, id), true, id);
  }
  for (const id of ["geyser_schedule_started_toggle_on", "geyser_timer_started_toggle_on"]) {
    assert.equal(isLockedAutomation(`automation.${id}`, id), false, id);
  }
});

test("every local file the app page loads is served on the public listener", async () => {
  const { readFileSync } = await import("node:fs");
  const { isPublicFile } = await import("../server/policy.js");
  const html = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
  const refs = [...html.matchAll(/(?:src|href)="(\/[^"#?]*)"/g)].map((m) => m[1]).filter((p) => p !== "/");
  assert.ok(refs.length > 5, "found the page's own files");
  for (const p of refs) assert.ok(isPublicFile(p, false), `public listener must serve ${p}`);
});

test("container series route: admin GET only, public only with the flag, nothing else matches", () => {
  const p = "/api/series/container:mac:jellyfin:cpu";
  assert.equal(matchRoute("GET", p, "lan").admin, true);
  assert.equal(matchRoute("GET", p, "public", false), null);
  assert.equal(matchRoute("GET", p, "public", true).admin, true);
  assert.equal(matchRoute("POST", p, "lan"), null);
  for (const bad of ["/api/series/a/b", "/api/containers/mac/jellyfin/history", "/api/containers/mac/a/stop"]) assert.equal(matchRoute("GET", bad, "lan"), null, bad);
});

test("tablet service calls cannot reach the inverter or a whole group", async () => {
  const { tabletTargetsAllowed: ok } = await import("../server/policy.js");
  assert.ok(ok({ entity_id: "media_player.kitchen" }, undefined));
  assert.ok(ok({ item: "ring the inverter man" }, { entity_id: ["todo.todo"] }));
  assert.ok(ok({ name: "Wall panel", message: "loaded" }));
  assert.ok(!ok({}, { entity_id: "switch.luxpower_inverter_charge" }));
  assert.ok(!ok({ entity_id: "switch.a, switch.inverter_b" }));
  assert.ok(!ok({ entity_id: "all" }));
  assert.ok(!ok({}, { area_id: "kitchen" }));
  assert.ok(!ok({ device_id: "abc" }));
});
