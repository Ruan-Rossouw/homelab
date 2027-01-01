// A small TTL cache that also coalesces: callers asking for the same key while
// it is being fetched share one upstream request. Each entry knows when it
// expires and expired ones are swept out on every insert, so an answer nobody
// asks for again does not stay in memory (the container has 192 MB).
export class Cache {
  constructor({ max = 64, now = Date.now } = {}) { this.max = max; this.now = now; this.map = new Map(); }

  get(key, ttlMs, make) {
    const now = this.now();
    const hit = this.map.get(key);
    if (hit && now - hit.at < ttlMs) return hit.v;
    for (const [k, e] of this.map) if (now - e.at >= e.ttl) this.map.delete(k);
    const entry = { at: now, ttl: ttlMs, v: null };
    entry.v = Promise.resolve().then(make);
    entry.v.catch(() => { if (this.map.get(key) === entry) this.map.delete(key); });
    this.map.delete(key);
    this.map.set(key, entry);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
    return entry.v;
  }
}

// At most n of fn() at a time.
export function limiter(n) {
  let busy = 0; const wait = [];
  return async (fn) => {
    while (busy >= n) await new Promise((r) => wait.push(r));
    busy++;
    try { return await fn(); } finally { busy--; const w = wait.shift(); if (w) w(); }
  };
}
