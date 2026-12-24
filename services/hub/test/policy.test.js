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

test("the public file list adds only the admin page, never the tablet", async () => {
  const { PUBLIC_FILES, PUBLIC_ADMIN_FILES } = await import("../server/policy.js");
  assert.deepEqual(PUBLIC_ADMIN_FILES.sort(), ["/admin", "/admin.html", "/admin.js"]);
  for (const f of [...PUBLIC_FILES, ...PUBLIC_ADMIN_FILES]) assert.ok(!/tablet/.test(f), f);
});
