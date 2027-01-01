import test from "node:test";
import assert from "node:assert/strict";
import { statusLines, syncStatusPage } from "../server/status-page.js";

const now = Date.parse("2027-01-02T05:00:00Z");
const attention = (items, missing = []) => ({ items, missing });
const backup = (ago) => ({ severity: "bad", title: "Backup failed", detail: `Last success: ${ago} hours ago` });

// Just enough of Notion's block API to run against.
function fakeNotion() {
  let n = 0;
  const mk = (type, line) => ({ id: `b${++n}`, type, [type]: { rich_text: [{ plain_text: line, text: { content: line } }] } });
  const blocks = [mk("paragraph", "Set up on 1 January 2027."), mk("heading_2", "Needs you"), mk("paragraph", "Nothing yet."), mk("heading_2", "Fixed since yesterday"), mk("paragraph", "Nothing yet.")];
  const fetch = async (url, { method, body }) => {
    const path = new URL(url).pathname.replace("/v1/blocks/", "").split("/");
    const b = body && JSON.parse(body);
    if (method === "DELETE") blocks.splice(blocks.findIndex((x) => x.id === path[0]), 1);
    else if (method === "PATCH" && path[1] === "children") {
      const at = b.after ? blocks.findIndex((x) => x.id === b.after) + 1 : blocks.length;
      blocks.splice(at, 0, ...b.children.map((c) => mk(c.type, c[c.type].rich_text[0].text.content)));
    } else if (method === "PATCH") {
      const x = blocks.find((y) => y.id === path[0]);
      x[x.type] = { rich_text: b[x.type].rich_text.map((r) => ({ ...r, plain_text: r.text.content })) };
    }
    return { ok: true, json: async () => ({ results: [...blocks], has_more: false }) };
  };
  const lines = () => blocks.map((x) => x[x.type].rich_text[0].plain_text);
  return { blocks, fetch, mk, lines };
}

const sync = (notion, items, restarts = []) => syncStatusPage({ token: "t", page: "p", attention: attention(items), restarts, now, fetch: notion.fetch });

test("information-only items are not asked of anyone", () => {
  const l = statusLines({ attention: attention([{ severity: "info", title: "Updates waiting" }]), restarts: [], now });
  assert.deepEqual(l.needs, ["✅ Nothing needs you."]);
});

test("the page is filled, then kept in step without touching what others wrote", async () => {
  const notion = fakeNotion();
  await sync(notion, [backup(40)]);
  assert.deepEqual(notion.lines(), ["🕒 Updated 2 Jan 2027, 07:00", "Needs you", "🔴 Backup failed — Last success: 40 hours ago", "Fixed since yesterday", "✅ Nothing had to be fixed."]);

  notion.blocks.splice(3, 0, notion.mk("paragraph", "My answer: leave it"));
  const id = notion.blocks[2].id;
  await sync(notion, [backup(41)], [{ machine: "Mac", count: 2 }]);
  assert.equal(notion.blocks[2].id, id, "edited in place");
  assert.deepEqual(notion.lines().slice(2), ["🔴 Backup failed — Last success: 41 hours ago", "My answer: leave it", "Fixed since yesterday", "🔧 2 automatic restarts on the Mac"]);

  await sync(notion, []);
  assert.deepEqual(notion.lines().slice(1), ["Needs you", "✅ Nothing needs you.", "My answer: leave it", "Fixed since yesterday", "✅ Nothing had to be fixed."]);
});
