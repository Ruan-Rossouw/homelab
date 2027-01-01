import { test, expect } from "./helpers.js";

// The admin lockout and the cross-site guard, on a hub of their own (port 8184):
// five wrong tokens lock the whole hub for five minutes, so this must not share
// a process with the other specs.
const LAN = "http://127.0.0.1:8184";
test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== "desktop-chrome", "device does not matter here"); });

test("requests with no token never count toward the lockout, a wrong one does", async ({ request }) => {
  const good = { Authorization: "Bearer test-token" };
  for (let i = 0; i < 12; i++) expect((await request.get(LAN + "/api/lists")).status()).toBe(401);
  expect((await request.get(LAN + "/api/lists", { headers: good })).status(), "still open after 12 token-less tries").toBe(200);
  for (let i = 0; i < 4; i++) expect((await request.get(LAN + "/api/lists", { headers: { Authorization: "Bearer wrong" } })).status()).toBe(401);
  expect((await request.get(LAN + "/api/lists", { headers: good })).status(), "4 wrong tries then the right token works (and resets)").toBe(200);
  for (let i = 0; i < 5; i++) await request.get(LAN + "/api/lists", { headers: { Authorization: "Bearer wrong" } });
  const locked = await request.get(LAN + "/api/lists", { headers: good });
  expect(locked.status(), "locked after 5 wrong tokens, even for the right one: 429, so a signed-in browser keeps its token").toBe(429);
  expect(Number(locked.headers()["retry-after"])).toBeGreaterThan(0);
  expect((await request.get(LAN + "/api/glance")).status(), "the glance is not behind the token").toBe(200);
});

test("a POST from another site is refused (Origin differs or is null)", async ({ request }) => {
  const h = { Authorization: "Bearer test-token", "X-Hub": "1" };
  const body = { summary: "x" };
  for (const origin of ["null", "https://evil.example", "http://127.0.0.1:9999"]) {
    expect((await request.post(LAN + "/api/lists/todo.todo/add", { headers: { ...h, Origin: origin }, data: body })).status(), origin).toBe(403);
  }
  // Same origin passes the guard (the hub then answers 429 if locked, 200 otherwise).
  const ok = await request.post(LAN + "/api/lists/todo.todo/add", { headers: { ...h, Origin: LAN }, data: body });
  expect([200, 429]).toContain(ok.status());
});
