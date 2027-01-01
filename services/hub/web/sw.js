// Keeps the app shell so Home opens with no signal. Network first, so a new
// version arrives as soon as there is a connection. Data (/api/*) is never
// cached here: the page itself remembers the last glance it saw.
var CACHE = "home-shell-v6";
var SHELL = ["/", "/app.css", "/app.js", "/icon.svg", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/apple-touch-icon.png"];
self.addEventListener("install", function (e) {
  // One by one, so a missing icon cannot stop the shell from being cached.
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); }));
  }));
  self.skipWaiting();
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || u.pathname.indexOf("/api/") === 0 || u.pathname.indexOf("/tablet") === 0) return;
  var key = r.mode === "navigate" ? "/" : r;   // /admin and /#house are the same shell as /
  var shell = SHELL.indexOf(u.pathname) >= 0 || r.mode === "navigate";
  e.respondWith(fetch(r).then(function (res) {
    // A redirected answer is a login page (Pangolin), not the file asked for.
    if (shell && res.ok && !res.redirected && (r.mode !== "navigate" || u.pathname === "/" || u.pathname === "/admin")) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }); }
    return res;
  }).catch(function () { return caches.match(key); }));
});
