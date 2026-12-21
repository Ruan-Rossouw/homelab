import { test } from "node:test";
import assert from "node:assert/strict";
import { leaderOf, outputRows, outputCall, playingElsewhere, transferCall, routeMusic } from "./outputs.js";

const OUT = [{ entity: "media_player.kitchen", name: "HomePod" }, { entity: "media_player.tv", name: "Apple TV" }];
const mp = (id, state, group = [], queue = id) => ({ entity_id: id, state, attributes: { group_members: group, active_queue: queue } });

test("nothing playing: no leader, rows cannot be toggled", () => {
  const s = { "media_player.kitchen": mp("media_player.kitchen", "idle"), "media_player.tv": mp("media_player.tv", "idle") };
  assert.equal(leaderOf(Object.values(s)), null);
  assert.ok(outputRows(OUT, s).every((r) => !r.canToggle && !r.on));
  assert.equal(outputCall(OUT, s, "media_player.tv"), null);
});

test("one player playing: the other is added with join", () => {
  const s = { "media_player.kitchen": mp("media_player.kitchen", "playing"), "media_player.tv": mp("media_player.tv", "idle") };
  const rows = outputRows(OUT, s);
  assert.deepEqual(rows.map((r) => r.on), [true, false]);
  assert.deepEqual(outputCall(OUT, s, "media_player.tv"), ["media_player", "join", { entity_id: "media_player.kitchen", group_members: ["media_player.tv"] }]);
});

test("grouped: both on, tapping one unjoins it", () => {
  const g = ["media_player.kitchen", "media_player.tv"];
  const s = { "media_player.kitchen": mp("media_player.kitchen", "playing", g), "media_player.tv": mp("media_player.tv", "playing", g) };
  assert.equal(leaderOf(Object.values(s)).entity_id, "media_player.kitchen");
  assert.deepEqual(outputRows(OUT, s).map((r) => r.on), [true, true]);
  assert.deepEqual(outputCall(OUT, s, "media_player.tv"), ["media_player", "unjoin", { entity_id: "media_player.tv" }]);
});

test("an unavailable player is not toggleable", () => {
  const s = { "media_player.kitchen": mp("media_player.kitchen", "playing"), "media_player.tv": mp("media_player.tv", "unavailable") };
  assert.equal(outputCall(OUT, s, "media_player.tv"), null);
});

test("playing from outside Music Assistant (no queue) is not a leader", () => {
  const s = { "media_player.kitchen": mp("media_player.kitchen", "playing", [], null), "media_player.tv": mp("media_player.tv", "off", [], null) };
  assert.equal(leaderOf(Object.values(s)), null);
  assert.equal(outputCall(OUT, s, "media_player.tv"), null);
  assert.equal(playingElsewhere(OUT, s), true);
});

test("transfer: restarts the playing track by name and artist on the playing output", () => {
  const s = {
    "media_player.kitchen": { entity_id: "media_player.kitchen", state: "playing", attributes: { group_members: [], active_queue: null, media_title: "Harder", media_artist: "Spoegwolf", media_album_name: "Kleiner" } },
    "media_player.tv": mp("media_player.tv", "off", [], null),
  };
  const [call, label] = transferCall(OUT, ["media_player.kitchen"], s);
  assert.deepEqual(call, ["music_assistant", "play_media", { entity_id: "media_player.kitchen", media_id: "Harder", media_type: "track", enqueue: "replace", artist: "Spoegwolf", album: "Kleiner" }]);
  assert.equal(label, "Harder \u2013 Spoegwolf");
});

test("transfer: nothing to transfer without a playing title", () => {
  const s = { "media_player.kitchen": mp("media_player.kitchen", "idle", [], null), "media_player.tv": mp("media_player.tv", "off", [], null) };
  assert.equal(transferCall(OUT, ["media_player.kitchen"], s), null);
});

test("transfer: reports the source, target and where the track had got to", () => {
  const s = {
    "media_player.kitchen": { entity_id: "media_player.kitchen", state: "playing", attributes: { group_members: [], active_queue: null, media_title: "Harder", media_artist: "Spoegwolf", media_position: 100, media_position_updated_at: "2026-12-21T09:00:00+00:00" } },
    "media_player.tv": mp("media_player.tv", "off", [], null),
  };
  const info = transferCall(OUT, ["media_player.kitchen"], s, Date.parse("2026-12-21T09:00:30+00:00"))[2];
  assert.deepEqual(info, { source: "media_player.kitchen", target: "media_player.kitchen", position: 130 });
});

test("routeMusic: Music Assistant's player when it owns the playback", () => {
  const hp = { entity_id: "media_player.hp", state: "playing", attributes: {} };
  const s = { "media_player.kitchen": mp("media_player.kitchen", "playing"), "media_player.tv": mp("media_player.tv", "idle", [], null) };
  assert.equal(routeMusic(hp, OUT, s).entity_id, "media_player.kitchen");
});

test("routeMusic: the speaker itself while it plays from outside Music Assistant", () => {
  const hp = { entity_id: "media_player.hp", state: "playing", attributes: {} };
  const s = { "media_player.kitchen": mp("media_player.kitchen", "playing", [], null), "media_player.tv": mp("media_player.tv", "idle", [], null) };
  assert.equal(routeMusic(hp, OUT, s), hp);
});

test("routeMusic: nothing playing resumes the Music Assistant queue", () => {
  const hp = { entity_id: "media_player.hp", state: "idle", attributes: {} };
  const s = { "media_player.kitchen": mp("media_player.kitchen", "idle"), "media_player.tv": mp("media_player.tv", "off", [], null) };
  assert.equal(routeMusic(hp, OUT, s).entity_id, "media_player.kitchen");
});

test("routeMusic: no outputs configured leaves things alone", () => {
  const hp = { entity_id: "media_player.hp", state: "idle", attributes: {} };
  assert.equal(routeMusic(hp, [], {}), hp);
});
