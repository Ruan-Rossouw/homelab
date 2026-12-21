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
