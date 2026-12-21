// Canned Home Assistant data for tests and screenshots (HUB_FIXTURES=1).
// A scenario is chosen per request with ?scenario=name, so one running hub
// can show every state. Nothing here is real data.
import { readFileSync, readdirSync } from "node:fs";

const dir = new URL("../fixtures/", import.meta.url);
const scenarios = {};
for (const f of readdirSync(dir)) if (f.endsWith(".json")) scenarios[f.replace(/\.json$/, "")] = JSON.parse(readFileSync(new URL(f, dir), "utf8"));

export const scenarioNames = () => Object.keys(scenarios);
export function scenario(name) {
  const s = scenarios[name] || scenarios["on-grid"];
  const stamp = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { entity_id: k, attributes: {}, last_changed: new Date(Date.now() - (v.ago_min ?? 90) * 60000).toISOString(), ...v }]));
  return { states: stamp(s.states), machines: s.machines };
}
