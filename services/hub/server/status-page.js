// Keeps a Notion page up to date for Claude Duet's morning brief. Duet can only
// read what is connected to it, so the house writes here. Off unless both
// NOTION_TOKEN and NOTION_STATUS_PAGE are set.
//
// The hub owns only the lines that start with one of its marks. Anything else
// on the page (answers, notes) is left alone, and a line whose detail changes
// is edited in place so that what is written under it stays.
const API = "https://api.notion.com/v1";
const MARK = { stamp: "🕒", bad: "🔴", warn: "🟠", none: "✅", fixed: "🔧" };
const SECTIONS = { needs: "Needs you", fixed: "Fixed since yesterday" };
const PLACEHOLDER = /^(Nothing yet\.|Set up on )/;

const text = (b) => (b[b.type]?.rich_text || []).map((r) => r.plain_text ?? r.text?.content ?? "").join("");
const rich = (content) => [{ type: "text", text: { content: content.slice(0, 1900) } }];
const ours = (line) => Object.values(MARK).some((m) => line.startsWith(m));
// What a line is about, without the detail that changes from hour to hour.
const key = (line) => line.split(" — ")[0];

// What the page should say.
export function statusLines({ attention, restarts, now }) {
  const needs = attention.items.filter((i) => i.severity !== "info")
    .map((i) => `${MARK[i.severity]} ${i.title}${i.detail ? ` — ${i.detail}` : ""}`);
  if (attention.missing.length) needs.push(`${MARK.warn} Could not check: ${attention.missing.join(", ")}`);
  if (!needs.length) needs.push(`${MARK.none} Nothing needs you.`);
  const fixed = restarts.filter((r) => r.count > 0).map((r) => `${MARK.fixed} ${r.count} automatic restart${r.count > 1 ? "s" : ""} on the ${r.machine}`);
  if (!fixed.length) fixed.push(`${MARK.none} Nothing had to be fixed.`);
  const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Johannesburg" }).format(now);
  return { stamp: `${MARK.stamp} Updated ${time}`, needs, fixed };
}

// The changes that turn the page's blocks into those lines.
export function plan(blocks, lines) {
  const ops = [];
  const headings = {};
  for (const [name, title] of Object.entries(SECTIONS)) headings[name] = blocks.find((b) => b.type.startsWith("heading_") && text(b) === title);
  const first = blocks[0];
  // The time of the last update is the first block of the page.
  const stamp = blocks.find((b) => b.type === "paragraph" && text(b).startsWith(MARK.stamp))
    || (first?.type === "paragraph" && PLACEHOLDER.test(text(first)) ? first : null);
  if (stamp) ops.push({ op: "update", id: stamp.id, type: "paragraph", line: lines.stamp });

  const kept = new Set(stamp ? [stamp.id] : []);
  const missing = [];
  for (const name of Object.keys(SECTIONS)) {
    const heading = headings[name];
    const have = new Map(blocks.filter((b) => b.type === "bulleted_list_item" && ours(text(b))).map((b) => [key(text(b)), b]));
    const add = [];
    for (const line of lines[name]) {
      const b = have.get(key(line));
      if (!b) { add.push(line); continue; }
      kept.add(b.id);
      if (text(b) !== line) ops.push({ op: "update", id: b.id, type: b.type, line });
    }
    if (!heading) missing.push({ name, add: lines[name] });
    else if (add.length) ops.push({ op: "append", after: heading.id, lines: add });
  }
  for (const b of blocks) {
    const line = b.type.startsWith("heading_") ? "" : text(b);
    if (!kept.has(b.id) && (ours(line) || PLACEHOLDER.test(line))) ops.push({ op: "delete", id: b.id });
  }
  if (missing.length) ops.push({ op: "sections", missing });
  return ops;
}

const bullet = (line) => ({ object: "block", type: "bulleted_list_item", bulleted_list_item: { rich_text: rich(line) } });

export async function syncStatusPage({ token, page, attention, restarts, now, fetch = globalThis.fetch }) {
  const call = async (method, path, body) => {
    const r = await fetch(API + path, {
      method, signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${token}`, "Notion-Version": "2022-06-28", "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw new Error(`Notion answered ${r.status} to ${method}`);
    return r.json();
  };
  const blocks = [];
  for (let cursor = null, n = 0; n < 5; n++) {
    const res = await call("GET", `/blocks/${page}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`);
    blocks.push(...res.results);
    if (!res.has_more) break;
    cursor = res.next_cursor;
  }
  for (const o of plan(blocks, statusLines({ attention, restarts, now }))) {
    if (o.op === "update") await call("PATCH", `/blocks/${o.id}`, { [o.type]: { rich_text: rich(o.line) } });
    else if (o.op === "delete") await call("DELETE", `/blocks/${o.id}`);
    else if (o.op === "append") await call("PATCH", `/blocks/${page}/children`, { after: o.after, children: o.lines.map(bullet) });
    else await call("PATCH", `/blocks/${page}/children`, { children: o.missing.flatMap((m) => [{ object: "block", type: "heading_2", heading_2: { rich_text: rich(SECTIONS[m.name]) } }, ...m.add.map(bullet)]) });
  }
}

// Automatic restarts in the last day, from the repair script's counter.
export async function autoRestarts(prometheusUrl, machines, fetch = globalThis.fetch) {
  const q = "increase(homelab_autoheal_restarts_total[24h])";
  const r = await fetch(`${prometheusUrl}/api/v1/query?query=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Prometheus answered ${r.status}`);
  const byIp = Object.fromEntries(machines.map((m) => m.split("=").reverse()));
  return (await r.json()).data.result.map((s) => ({ machine: byIp[String(s.metric.instance).split(":")[0]] === "dell" ? "Dell" : "Mac", count: Math.round(Number(s.value[1])) }));
}

export function startStatusPage({ token, page, attention, restarts, log, every = 30 * 60000 }) {
  if (!token || !page) return null;
  const run = async () => {
    try { await syncStatusPage({ token, page, attention: await attention(), restarts: await restarts(), now: Date.now() }); }
    catch (e) { log("status page not updated:", e.message); }
  };
  const first = setTimeout(run, 60000); first.unref();
  const timer = setInterval(run, every); timer.unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}
