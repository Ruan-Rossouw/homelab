// A tiny gate in front of the Docker socket. It forwards exactly three kinds
// of request and refuses everything else with 403, so even a hub that is fully
// compromised cannot create, exec into, kill or delete containers, nor read
// images, volumes, networks or host info.
//
//   GET  /containers/json[?all=1]                      list
//   POST /containers/<name>/(start|stop|restart)       act
//   GET  /_ping                                        health
//
// Request bodies are never forwarded, and only a fixed set of headers is.
import http from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";

export const ALLOW = [
  ["GET", /^\/containers\/json(\?all=(0|1|true|false))?$/],
  ["GET", /^\/_ping$/],
  ["POST", /^\/containers\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}\/(start|stop|restart)(\?t=\d{1,3})?$/],
];

export const allowed = (method, url) => ALLOW.some(([m, re]) => m === method && re.test(url));

const digest = (v) => createHash("sha256").update(v).digest();

// With a token set, every request must carry it ("Authorization: Bearer ...").
// The Dell's guard is reachable over the LAN, so it needs one on top of the
// firewall rule that limits it to the Mac.
export function createGuard(socketPath, token = "") {
  const want = token ? digest(token) : null;
  return http.createServer((req, res) => {
    if (want && !timingSafeEqual(digest((req.headers.authorization || "").replace(/^Bearer /, "")), want)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      return res.end('{"message":"token needed"}');
    }
    if (!allowed(req.method, req.url)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      return res.end('{"message":"refused by docker-guard"}');
    }
    req.resume(); // any body is read and thrown away
    const up = http.request({ socketPath, path: req.url, method: req.method, headers: { Host: "docker", "Content-Length": "0" } }, (r) => {
      res.writeHead(r.statusCode, { "Content-Type": r.headers["content-type"] || "application/json" });
      r.pipe(res);
    });
    up.on("error", () => { res.writeHead(502); res.end('{"message":"docker unreachable"}'); });
    up.end();
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createGuard(process.env.DOCKER_SOCK || "/var/run/docker.sock", process.env.GUARD_TOKEN || "").listen(2375, "0.0.0.0", () => console.log("docker-guard on :2375"));
}
