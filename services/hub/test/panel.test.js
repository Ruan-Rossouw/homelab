import test from "node:test";
import assert from "node:assert/strict";
import { matchRoute } from "../server/policy.js";

test("the panel's heartbeat and its age are for the home network only", () => {
  assert.ok(matchRoute("POST", "/api/hass/beat", "lan"));
  assert.ok(matchRoute("GET", "/api/panel", "lan"));
  for (const admin of [false, true]) {
    assert.equal(matchRoute("POST", "/api/hass/beat", "public", admin), null);
    assert.equal(matchRoute("GET", "/api/panel", "public", admin), null);
  }
});
