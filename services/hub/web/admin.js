(function () {
  "use strict";
  var KEY = "hub-admin-token", view = document.getElementById("view"), tab = "house", timer;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var token = function () { return localStorage.getItem(KEY) || ""; };
  var q = location.search;

  function api(method, path) {
    return fetch(path + (method === "GET" ? q : ""), { method: method, headers: { Authorization: "Bearer " + token(), "X-Hub": "1" } }).then(function (r) {
      if (r.status === 401) { localStorage.removeItem(KEY); login("That token was not accepted."); throw new Error("401"); }
      return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; });
    });
  }
  function login(msg) {
    clearInterval(timer);
    view.innerHTML = '<form class="login" id="lf"><label for="tk">Admin token</label><input id="tk" type="password" autocomplete="current-password" required>' +
      '<button class="btn" type="submit">Unlock</button>' + (msg ? '<div class="banner">' + esc(msg) + "</div>" : "") + "</form>";
    document.getElementById("lf").onsubmit = function (e) { e.preventDefault(); localStorage.setItem(KEY, document.getElementById("tk").value); show(tab); };
  }
  var fmtDur = function (s) { if (s == null) return "–"; var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600); return d ? d + " d " + h + " h" : h + " h " + Math.floor(s % 3600 / 60) + " m"; };
  var meter = function (p) { return '<div class="meter ' + (p > 90 ? "crit" : p > 75 ? "hot" : "") + '"><i style="width:' + Math.min(100, p || 0) + '%"></i></div>'; };
  var n = function (v, u) { return v == null ? "–" : v + (u || ""); };

  function house(h) {
    var d = h.details, g = function (l, v) { return "<span class=\"k\">" + l + "</span><span class=\"v\">" + v + "</span>"; };
    return '<h2>Power</h2><div class="cards"><div class="mach"><h3>' + (h.onGrid === true ? "On the grid" : h.onGrid === false ? "Power cut" : "Grid unknown") + "</h3><div class=\"kv\">" +
      g("Battery", n(h.batteryPct, " %")) + g("Runtime", h.runtimeMin == null ? "–" : Math.floor(h.runtimeMin / 60) + " h " + h.runtimeMin % 60 + " m") +
      g("Load", n(h.loadW, " W")) + g("Solar", n(h.solarW, " W")) + g("Grid voltage", n(d.gridVolts, " V")) + g("From grid", n(d.gridFromW, " W")) + g("To grid", n(d.gridToW, " W")) +
      '</div></div><div class="mach"><h3>Battery</h3><div class="kv">' + g("Voltage", n(d.batteryVolts, " V")) + g("Capacity", n(d.batteryAh, " Ah")) + g("Temperature", n(d.batteryTempC, " °C")) +
      g("Power", n(d.batteryPowerW, " W")) + g("Charged today", n(d.chargeTodayKwh, " kWh")) + g("Discharged today", n(d.dischargeTodayKwh, " kWh")) +
      '</div></div><div class="mach"><h3>Today</h3><div class="kv">' + g("From grid", n(d.gridTodayKwh, " kWh")) + g("Exported", n(d.exportTodayKwh, " kWh")) + g("Solar", n(d.pvTodayKwh, " kWh")) +
      g("Grid cost", esc(h.gridCostToday)) + g("Geyser", d.geyserOn ? "on (" + n(d.geyserW, " W") + ")" : "off") + g("Tariff", esc(d.tariffBlock)) +
      '</div></div></div><h2>People</h2><div class="cards">' + h.people.map(function (p) { return '<div class="mach"><h3>' + esc(p.name) + "<span>" + esc(p.state) + "</span></h3></div>"; }).join("") + "</div>";
  }
  function machines(m) {
    var out = '<h2>Machines</h2><div class="cards">' + m.machines.map(function (x) {
      return '<div class="mach"><h3>' + esc(x.name) + '<span><i class="dot ' + (x.up ? "" : "exited") + '"></i> ' + (x.up ? "up" : "down") + "</span></h3><div class=\"kv\">" +
        "<span class="k">CPU</span><span class="v">" + n(x.cpuPct, " %") + "</span>" + meter(x.cpuPct) + "<span class="k">Memory</span><span class="v">" + n(x.memUsedPct, " %") + " of " + n(x.memTotalGb, " GB") + "</span>" + meter(x.memUsedPct) +
        "<span class="k">Disk</span><span class="v">" + n(x.diskUsedPct, " %") + " · " + n(x.diskFreeGb, " GB free") + "</span>" + meter(x.diskUsedPct) +
        "<span class="k">Load</span><span class="v">" + n(x.load1) + "</span><span class="k">Temperature</span><span class="v">" + n(x.tempC, " °C") + "</span><span class="k">Uptime</span><span class="v">" + fmtDur(x.uptimeS) + "</span></div></div>";
    }).join("") + "</div><h2>Containers</h2><ul class=\"clist\">";
    m.containers.sort(function (a, b) { return (a.state === "running") - (b.state === "running") || a.host.localeCompare(b.host) || String(a.name).localeCompare(b.name); });
    out += m.containers.map(function (c) {
      if (c.error) return '<li class="crow"><i class="dot exited"></i><div><div class="nm">' + esc(c.host) + '</div><div class="meta">' + esc(c.error) + "</div></div></li>";
      var cls = c.health === "unhealthy" ? "unhealthy" : c.state;
      return '<li class="crow"><i class="dot ' + esc(cls) + '"></i><div><div class="nm">' + esc(c.name) + ' <span class="meta">on ' + esc(c.host) + '</span></div><div class="meta">' + esc(c.status) +
        (c.cpuPct != null ? " · " + c.cpuPct + " % CPU · " + c.memMb + " MB" : "") + '</div></div><div class="acts">' +
        (c.state === "running" ? (c.protected ? "" : '<button class="btn danger" data-act="stop" data-h="' + esc(c.host) + '" data-n="' + esc(c.name) + '">Stop</button>') + '<button class="btn" data-act="restart" data-h="' + esc(c.host) + '" data-n="' + esc(c.name) + '">Restart</button>'
          : '<button class="btn" data-act="start" data-h="' + esc(c.host) + '" data-n="' + esc(c.name) + '">Start</button>') + "</div></li>";
    }).join("") + "</ul>";
    return out;
  }
  function show(t) {
    tab = t; clearInterval(timer);
    [].forEach.call(document.querySelectorAll("[data-tab]"), function (b) { b.setAttribute("aria-pressed", b.dataset.tab === t); b.style.borderColor = b.dataset.tab === t ? "#7fd6c2" : ""; });
    if (!token()) return login();
    var load = function () {
      api("GET", t === "house" ? "/api/house" : "/api/machines").then(function (d) { view.innerHTML = t === "house" ? house(d) : machines(d); }).catch(function (e) { if (e.message !== "401") view.innerHTML = '<div class="banner">' + esc(e.message) + "</div>"; });
    };
    load(); timer = setInterval(load, 10000);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.dataset.tab) return show(b.dataset.tab);
    if (b.id === "logout") { localStorage.removeItem(KEY); return login(); }
    if (b.dataset.act) {
      var verb = b.dataset.act;
      if (!confirm(verb[0].toUpperCase() + verb.slice(1) + " " + b.dataset.n + " on " + b.dataset.h + "?")) return;
      b.disabled = true;
      api("POST", "/api/containers/" + encodeURIComponent(b.dataset.h) + "/" + encodeURIComponent(b.dataset.n) + "/" + verb).then(function () { show("machines"); }).catch(function (er) { alert(er.message); b.disabled = false; });
    }
  });
  show(tab);
})();
