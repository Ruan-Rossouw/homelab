// Keeps the page shell so the app opens with no signal. Data is never cached
// here: the page itself remembers the last answer while it is open.
var SHELL = ["/", "/app.css", "/glance.js", "/icon.svg"];
self.addEventListener("install", function (e) { e.waitUntil(caches.open("glance-v1").then(function (c) { return c.addAll(SHELL); })); self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.pathname.indexOf("/api/") === 0) return;
  e.respondWith(fetch(e.request).catch(function () { return caches.match(e.request); }));
});
