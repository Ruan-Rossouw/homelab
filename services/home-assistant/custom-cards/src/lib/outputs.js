// "Play on": which Music Assistant players share the music that is playing
// now, and the Home Assistant call that adds or removes one of them.
//
// `outputs` are the players to offer: [{ entity, name }]. Music Assistant's
// players expose `group_members` (the leader first, then who joins it).

const ACTIVE = new Set(["playing", "paused", "buffering"]);

// Music Assistant can only group what it plays itself, which is a player with
// a queue (`active_queue`). A speaker playing from an iPhone over AirPlay is
// "playing" too, but has no queue, and a join on it fails.
function ownsPlayback(p) {
  return ACTIVE.has(p.state) && !!p.attributes?.active_queue;
}

function membersOf(entity) {
  const m = entity?.attributes?.group_members;
  return Array.isArray(m) ? m : [];
}

// The player the others join: the first member of a group that is playing, or
// failing that a lone player that is playing or paused. Null when Music
// Assistant is not playing anything.
export function leaderOf(players) {
  const list = players.filter((p) => p && p.state !== "unavailable");
  const grouped = list.find((p) => ownsPlayback(p) && membersOf(p).length > 1 && membersOf(p)[0] === p.entity_id);
  if (grouped) return grouped;
  return list.find(ownsPlayback) || null;
}

// True when a speaker is playing but not through Music Assistant (AirPlay from
// a phone, say), so the panel can say why it cannot add speakers.
export function playingElsewhere(outputs, states) {
  const players = outputs.map((o) => states[o.entity]).filter(Boolean);
  return !leaderOf(players) && players.some((p) => p.state === "playing");
}

// One row per output: its name, whether it is in the playing group, and
// whether it can be toggled (needs something playing through Music Assistant).
export function outputRows(outputs, states) {
  const players = outputs.map((o) => states[o.entity]).filter(Boolean);
  const leader = leaderOf(players);
  const inGroup = new Set(leader ? (membersOf(leader).length ? membersOf(leader) : [leader.entity_id]) : []);
  return outputs.map((o) => {
    const e = states[o.entity];
    return {
      entity: o.entity,
      name: o.name || e?.attributes?.friendly_name || o.entity,
      available: !!e && e.state !== "unavailable",
      on: inGroup.has(o.entity),
      canToggle: !!e && e.state !== "unavailable" && !!leader,
    };
  });
}

// The call for tapping an output: join it to the leader, or take it out of the
// group. Null when nothing is playing through Music Assistant.
export function outputCall(outputs, states, target) {
  const rows = outputRows(outputs, states);
  const row = rows.find((r) => r.entity === target);
  if (!row || !row.canToggle) return null;
  const leader = leaderOf(outputs.map((o) => states[o.entity]).filter(Boolean));
  if (row.on) return ["media_player", "unjoin", { entity_id: target }];
  return ["media_player", "join", { entity_id: leader.entity_id, group_members: [target] }];
}

// "Transfer to Music Assistant": a speaker that is playing from outside Music
// Assistant (AirPlay from a phone) cannot be taken over, because Music
// Assistant cannot read the stream. The nearest thing is to look the current
// track up by name and artist in Music Assistant and start it on the same
// speaker, then seek to where it had got to: a short gap.
// `sources` are the players that report the title (the HomePod's own entity
// and the Music Assistant players); returns [call, label] or null.
export function transferCall(outputs, sources, states, nowMs = Date.now()) {
  const src = sources.map((id) => states[id])
    .find((e) => e && e.state === "playing" && String(e.attributes?.media_title || "").trim());
  if (!src) return null;
  const outs = outputs.map((o) => states[o.entity]).filter((e) => e && e.state !== "unavailable");
  const target = outs.find((e) => e.state === "playing") || outs[0];
  if (!target) return null;
  const a = src.attributes;
  const title = String(a.media_title).trim();
  const artist = String(a.media_artist || "").trim();
  const data = { entity_id: target.entity_id, media_id: title, media_type: "track", enqueue: "replace" };
  if (artist) data.artist = artist;
  if (a.media_album_name) data.album = String(a.media_album_name).trim();
  // Where the track had got to, so it can be resumed rather than restarted.
  let position = Number(a.media_position);
  if (Number.isFinite(position) && a.media_position_updated_at && src.state === "playing") {
    position += Math.max(0, (nowMs - new Date(a.media_position_updated_at).getTime()) / 1000);
  }
  const info = { source: src.entity_id, target: target.entity_id, position: Number.isFinite(position) ? Math.round(position) : 0 };
  return [["music_assistant", "play_media", data], artist ? `${title} \u2013 ${artist}` : title, info];
}

// Which player the panel's play / pause / next / volume buttons should talk to
// for music. `entity` is the player the panel would use on its own (the
// HomePod's own entity). Through Music Assistant when it is playing or paused on
// something, or has a queue to resume; directly only when the speaker is
// playing from outside Music Assistant, so pausing that still works.
export function routeMusic(entity, outputs, states) {
  const players = outputs.map((o) => states[o.entity]).filter((e) => e && e.state !== "unavailable");
  if (!players.length) return entity;
  const leader = leaderOf(players);
  if (leader) return leader;
  if (entity && entity.state === "playing") return entity;
  return players.find((p) => p.attributes?.active_queue) || entity;
}

// The player that leads the playing group, from the configured outputs.
export function leaderOfStates(outputs, states) {
  return leaderOf(outputs.map((o) => states[o.entity]).filter(Boolean));
}
