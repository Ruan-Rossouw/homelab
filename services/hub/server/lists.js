// To-do lists (reminders, to-do, shopping) read through Home Assistant's
// websocket and edited through the todo services. Each service call is built
// here from validated values; the list must be one of LIST_ENTITIES.
import { LIST_ENTITIES } from "./policy.js";
import { bad, obj, str, when } from "./validate.js";

const pad = (n) => String(n).padStart(2, "0");

// HA gives "YYYY-MM-DD" (all day) or an ISO date-time. -> epoch ms or null.
export function dueMs(v) {
  if (typeof v !== "string" || !v) return null;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const t = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime() : Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

export function mapItems(items) {
  return (Array.isArray(items) ? items : []).filter((i) => i && typeof i.uid === "string").map((i) => ({
    uid: i.uid, summary: String(i.summary ?? ""), status: i.status === "completed" ? "completed" : "needs_action",
    due: dueMs(i.due), description: i.description ? String(i.description) : null,
    completed: i.status === "completed" ? dueMs(i.completed) : null,
  }));
}

// ms -> the due fields HA wants: a plain date when it is local midnight.
export function dueFields(ms) {
  if (ms === null) return { due_date: null };
  const d = new Date(ms);
  if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0) return { due_date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` };
  return { due_datetime: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00` };
}

export function checkList(entity) {
  if (!LIST_ENTITIES.includes(entity)) throw bad("list not allowed", 403);
  return entity;
}

const uid = (v) => str(v, "uid", { min: 1, max: 100 });

// Returns the HA service call for a validated request.
export function buildListCall(entity, action, body) {
  checkList(entity);
  const b = obj(body);
  const target = { entity_id: entity };
  if (action === "add") {
    const data = { item: str(b.summary, "summary") };
    const due = when(b.due, "due");
    if (due !== null) Object.assign(data, dueFields(due));
    return { domain: "todo", service: "add_item", data, target };
  }
  if (action === "remove") return { domain: "todo", service: "remove_item", data: { item: [uid(b.uid)] }, target };
  if (action === "update") {
    const data = { item: uid(b.uid) };
    let changes = 0;
    if (b.summary !== undefined) { data.rename = str(b.summary, "summary"); changes++; }
    if (b.status !== undefined) {
      if (b.status !== "completed" && b.status !== "needs_action") throw bad("status must be completed or needs_action");
      data.status = b.status; changes++;
    }
    if (b.due !== undefined) { Object.assign(data, dueFields(when(b.due, "due"))); changes++; }
    if (!changes) throw bad("nothing to change");
    return { domain: "todo", service: "update_item", data, target };
  }
  throw bad("unknown action", 404);
}

export class Lists {
  constructor({ ha }) { this.ha = ha; }
  async get() {
    const lists = await Promise.all(LIST_ENTITIES.filter((id) => this.ha.states[id]).map(async (id) => {
      let items = []; let error = false;
      try { items = mapItems((await this.ha.callWS({ type: "todo/item/list", entity_id: id })).items); } catch { error = true; }
      const name = (this.ha.states[id].attributes.friendly_name || id).replace(/[^\p{L}\p{N} '’-]+/gu, "").trim() || id;
      return error ? { id, name, items, error } : { id, name, items };
    }));
    return { lists };
  }
  async act(entity, action, body) {
    const c = buildListCall(entity, action, body);
    if (!this.ha.states[entity]) throw bad("list not found", 404);
    await this.ha.callAdmin(c.domain, c.service, c.data, c.target);
    return { ok: true };
  }
}
