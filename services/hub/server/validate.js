// Small input checks shared by the write routes. Every failure is an error
// with a status, which index.js turns into {"error": "..."}.
export const bad = (message, status = 400) => Object.assign(new Error(message), { status });

export function obj(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad("body must be a JSON object");
  return body;
}

export function str(v, name, { min = 1, max = 200 } = {}) {
  if (typeof v !== "string") throw bad(`${name} must be a string`);
  const s = v.trim();
  if (s.length < min || s.length > max) throw bad(`${name} must be ${min} to ${max} characters`);
  if (/[\u0000-\u001f\u007f]/.test(s)) throw bad(`${name} has control characters`);
  return s;
}

export function oneOf(v, name, list) {
  if (typeof v !== "string" || !list.includes(v)) throw bad(`${name} is not allowed`);
  return v;
}

// A time in epoch milliseconds, or null.
export function when(v, name) {
  if (v === null || v === undefined) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 4102444800000) throw bad(`${name} must be a time in milliseconds or null`);
  return Math.round(v);
}

export function boolean(v, name) {
  if (typeof v !== "boolean") throw bad(`${name} must be true or false`);
  return v;
}

export const clientIp = (req) => req.socket.remoteAddress;
