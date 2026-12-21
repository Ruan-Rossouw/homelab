// The glance page: are we on the grid? ES5-style on purpose so any phone,
// old or new, can run it without a build step.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var last = null, lastOk = 0;
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  function mins(m) { if (m == null || m < 0) return ""; var h = Math.floor(m / 60), r = m % 60; return h > 0 ? h + " h " + (r < 10 ? "0" : "") + r + " min" : r + " min"; }
  function power(w) { return w >= 1000 ? { v: (w / 1000).toFixed(1), u: "kW" } : { v: String(Math.round(w)), u: "W" }; }
  function accent(p) { return p < 25 ? "#ff7a59" : p < 50 ? "#ffc857" : "#7fd6c2"; }
  function tile(label, value, unit, sub) {
    return '<div class="tile"><span class="label">' + esc(label) + '</span><div class="value">' + esc(value) + (unit ? "<small>" + esc(unit) + "</small>" : "") + "</div>" + (sub ? '<div class="sub">' + esc(sub) + "</div>" : "") + "</div>";
  }
  function render(g, stale) {
    var cls = g.onGrid === true ? "on" : g.onGrid === false ? "off" : "unknown";
    document.body.className = cls;
    $("title").textContent = g.onGrid === true ? "On the grid" : g.onGrid === false ? "Power cut" : "Grid unknown";
    var since = g.sinceMs != null ? mins(Math.round(g.sinceMs / 60000)) : "";
    $("since").textContent = since ? (g.onGrid === false ? "out for " : g.onGrid === true ? "for " : "") + since : "";
    var h = "", p = g.batteryPct;
    if (p != null) {
      h += '<div class="big" style="--accent:' + accent(p) + '"><div class="pct">' + Math.round(p) + "<small>%</small></div>";
      if (g.onGrid === false && g.runtimeMin != null) h += '<div class="run"><span>Battery lasts about</span>' + esc(mins(g.runtimeMin)) + "</div>";
      else if (g.onGrid === true) h += '<div class="run"><span>Battery</span>' + (g.charging ? "charging" : "full enough") + "</div>";
      h += '</div><div class="bar" style="--accent:' + accent(p) + '"><i style="width:' + Math.max(0, Math.min(100, p)) + '%"></i></div>';
    }
    var t = [];
    if (g.loadW > 0) { var l = power(g.loadW); t.push(tile("Using", l.v, l.u, g.onGrid === false ? "from the battery" : "in the house")); }
    if (g.onGrid !== false && g.solarW > 0) { var s = power(g.solarW); t.push(tile("Solar", s.v, s.u, "right now")); }
    if (g.gridCostToday != null && g.gridCostToday !== "unknown" && g.gridCostToday !== "unavailable") t.push(tile("Grid today", String(g.gridCostToday).replace(/^(\d)/, "R $1"), "", "so far"));
    if (t.length) h += '<div class="tiles">' + t.join("") + "</div>";
    $("body").innerHTML = h;
    $("stale").hidden = !stale && !g.stale;
    $("updated").textContent = lastOk ? "Updated " + new Date(lastOk).toTimeString().slice(0, 5) : "";
  }
  function poll() {
    var x = new XMLHttpRequest();
    x.open("GET", "/api/glance" + location.search);
    x.timeout = 10000;
    x.onload = function () {
      if (x.status !== 200) return fail();
      try { last = JSON.parse(x.responseText); lastOk = Date.now(); render(last, false); } catch (e) { fail(); }
    };
    x.onerror = x.ontimeout = fail;
    x.send();
  }
  function fail() { if (last) render(last, true); else { $("title").textContent = "No connection"; $("stale").hidden = false; } }
  poll(); setInterval(poll, 15000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) poll(); });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(function () {});
})();
