// The Home app shell: Home (grid glance), House and Machines (admin token).
// Plain ES2015 on purpose: no build step, runs on iOS Safari 14+.
(function () {
  "use strict";
  var KEY = "hub-admin-token", LAST = "hub-last-glance";
  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;
  var TABS = ["home", "house", "machines"];
  var TITLES = { home: "Home", house: "House", machines: "Machines" };
  var admin = true, tab = "home", timer = null, loadSeq = 0;
  var glance = null, lastOk = 0, mdata = null, scrolls = {};
  var token = function () { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  // ---- formatting (same rules as the old glance page) ----
  function mins(m) { if (m == null || m < 0) return ""; var h = Math.floor(m / 60), r = m % 60; return h > 0 ? h + " h " + (r < 10 ? "0" : "") + r + " min" : r + " min"; }
  function power(w) { return w >= 1000 ? { v: (w / 1000).toFixed(1), u: "kW" } : { v: String(Math.round(w)), u: "W" }; }
  function accent(p) { return p < 25 ? "var(--red)" : p < 50 ? "var(--orange)" : "var(--green)"; }
  function n(v, u) { return v == null ? "–" : v + (u || ""); }
  function fmtDur(s) { if (s == null) return "–"; var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600); return d ? d + " d " + h + " h" : h + " h " + Math.floor(s % 3600 / 60) + " m"; }
  function pretty(s) { if (s == null || s === "") return "–"; s = String(s).replace(/_/g, " "); return s.charAt(0).toUpperCase() + s.slice(1); }
  function hhmm(t) { var d = new Date(t); return (d.getHours() < 10 ? "0" : "") + d.getHours() + ":" + (d.getMinutes() < 10 ? "0" : "") + d.getMinutes(); }

  // ---- icons ----
  function svg(inner, cls) { return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"' + (cls ? ' class="' + cls + '"' : "") + ">" + inner + "</svg>"; }
  var BOLT = '<path d="M13.2 2.8 4.6 13.6h6.6l-.9 7.6 8.9-11h-6.6z"/>';
  var ICON = {
    on: svg(BOLT),
    off: svg(BOLT + '<path d="M4 4l16 16" stroke-width="2.4"/>'),
    unknown: svg('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2.9-1.2 1.8M12 16.8h.01" stroke="#48484a" fill="none" stroke-width="2"/>', "line"),
    battery: svg('<rect x="2.5" y="7" width="17" height="10" rx="2.8"/><path d="M22 10.5v3"/>'),
    bolt: svg(BOLT), sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>'),
    cash: svg('<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>'),
    lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>'),
    chev: '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5.5 15.5 12 9 18.5"/></svg>'
  };

  // ---- shell: mood, tabs, large title ----
  function setMood(m) { root.setAttribute("data-mood", m); }
  function updateChrome() {
    var lt = document.querySelector("#screen-" + tab + " .lt");
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var th = lt ? lt.offsetHeight : 41;
    $("navbar").classList.toggle("collapsed", y > th * 0.6);
  }
  var ticking = false;
  window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(function () { ticking = false; updateChrome(); }); } }, { passive: true });

  function routeFromHash() {
    var h = (location.hash || "").replace("#", "");
    if (TABS.indexOf(h) >= 0) return h;
    return location.pathname.replace(/\/+$/, "") === "/admin" ? "house" : "home";
  }
  function show(t) {
    if (!admin && t !== "home") t = "home";
    scrolls[tab] = window.pageYOffset;
    var changed = t !== tab;
    tab = t;
    if (changed) clearLogin();
    root.setAttribute("data-tab", t);
    TABS.forEach(function (k) {
      var s = $("screen-" + k); s.hidden = k !== t;
      var a = $("tab-" + k); if (k === t) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    $("nb-title").textContent = TITLES[t];
    $("logout").hidden = t === "home" || !token();
    if (changed) window.scrollTo(0, scrolls[t] || 0);
    updateChrome();
    startLoop();
  }
  window.addEventListener("hashchange", function () { show(routeFromHash()); });
  $("tabbar").addEventListener("click", function (e) {
    var a = e.target.closest ? e.target.closest(".tab") : null; if (!a) return;
    if (a.getAttribute("data-tab") === tab) { e.preventDefault(); window.scrollTo(0, 0); }
  });

  // ---- data loop ----
  function startLoop() {
    clearInterval(timer);
    load();
    timer = setInterval(load, tab === "home" ? 15000 : 10000);
  }
  function load() {
    if (tab === "home") return loadHome();
    return loadAdmin(tab);
  }

  function getJSON(path, auth) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open("GET", path + location.search);
      x.timeout = 10000;
      if (auth) x.setRequestHeader("Authorization", "Bearer " + token());
      x.onload = function () {
        var j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* not json */ }
        if (x.status === 401) return reject(new Error("401"));
        if (x.status !== 200 || !j) return reject(new Error((j && j.error) || "HTTP " + x.status));
        resolve(j);
      };
      x.onerror = x.ontimeout = function () { reject(new Error("No connection")); };
      x.send();
    });
  }
  function post(path) {
    return fetch(path, { method: "POST", headers: { Authorization: "Bearer " + token(), "X-Hub": "1" } }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { signOut("That token was not accepted."); throw new Error("Not signed in"); }
        if (!r.ok) throw new Error(j.error || "Failed (" + r.status + ")");
        return j;
      });
    });
  }

  // ---- Home ----
  function tile(label, icon, color, value, unit, sub) {
    return '<div class="tile"><div class="tile-h"><span class="tico" style="--tc:' + color + '">' + icon + "</span>" + esc(label) + '</div><div class="value">' + esc(value) + (unit ? "<small>" + esc(unit) + "</small>" : "") + "</div>" + (sub ? '<div class="sub">' + esc(sub) + "</div>" : "") + "</div>";
  }
  function heroState(g) {
    var cls = g.onGrid === true ? "on" : g.onGrid === false ? "off" : "unknown";
    return { cls: cls, title: cls === "on" ? "On the grid" : cls === "off" ? "Power cut" : "Grid unknown" };
  }
  function sinceText(g) {
    var s = g.sinceMs != null ? mins(Math.round(g.sinceMs / 60000)) : "";
    return s ? (g.onGrid === false ? "out for " : g.onGrid === true ? "for " : "") + s : "";
  }
  function renderHome(g, stale) {
    var st = heroState(g);
    setMood(st.cls);
    $("title").textContent = st.title;
    $("since").textContent = sinceText(g);
    $("hero-icon").innerHTML = ICON[st.cls];
    var h = "", p = g.batteryPct;
    if (p != null) {
      var w = Math.max(0, Math.min(100, p));
      h += '<section class="card batt" style="--accent:' + accent(p) + '"><div class="card-h">' + ICON.battery + "Battery</div><div class=\"batt-row\"><div class=\"pct\">" + Math.round(p) + "<small>%</small></div>";
      if (g.onGrid === false && g.runtimeMin != null) h += '<div class="run"><span>Battery lasts about</span>' + esc(mins(g.runtimeMin)) + "</div>";
      else if (g.onGrid === true) h += '<div class="run"><span>Battery</span>' + (g.charging ? "charging" : "on mains") + "</div>";
      h += '</div><div class="cap" role="progressbar" aria-label="Battery charge" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(w) + '"><i style="width:' + w + '%"></i></div></section>';
    }
    var t = [];
    if (g.loadW > 0) { var l = power(g.loadW); t.push(tile("Using", ICON.bolt, "var(--orange)", l.v, l.u, g.onGrid === false ? "from the battery" : "in the house")); }
    if (g.onGrid !== false && g.solarW > 0) { var s = power(g.solarW); t.push(tile("Solar", ICON.sun, "#e6a800", s.v, s.u, "right now")); }
    if (g.gridCostToday) t.push(tile("Grid today", ICON.cash, "var(--blue)", g.gridCostToday, "", "so far"));
    if (t.length) h += '<div class="tiles">' + t.join("") + "</div>";
    $("body").innerHTML = h;
    $("home-grid").classList.toggle("nobatt", p == null);
    $("stale").hidden = !stale && !g.stale;
    $("updated").textContent = lastOk ? "Updated " + hhmm(lastOk) : "";
  }
  function loadHome() {
    return getJSON("/api/glance").then(function (g) {
      glance = g; lastOk = Date.now();
      try { localStorage.setItem(LAST, JSON.stringify({ g: g, t: lastOk })); } catch (e) { /* private mode */ }
      renderHome(g, false);
    }).catch(function () {
      if (glance) renderHome(glance, true);
      else { $("title").textContent = "No connection"; $("since").textContent = ""; $("stale").hidden = false; }
    });
  }
  function restoreLast() {
    try { var o = JSON.parse(localStorage.getItem(LAST) || "null"); if (o && o.g) { glance = o.g; lastOk = o.t || 0; renderHome(glance, true); } } catch (e) { /* ignore */ }
  }

  // ---- sign in ----
  function showLogin(t, msg) {
    var box = $("auth-" + t);
    box.innerHTML = '<div class="signin">' +
      '<div class="lock-ico">' + ICON.lock + "</div><h2>Sign in</h2><p>Enter the admin token to see the " + (t === "house" ? "house details" : "machines and containers") + ".</p>" +
      '<form id="login-form" novalidate><label for="tk" class="sr" style="position:absolute;left:-9999px">Admin token</label>' +
      '<input class="field" id="tk" type="password" placeholder="Admin token" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" required>' +
      (msg ? '<div class="banner error" id="login-error" role="alert">' + esc(msg) + "</div>" : "") +
      '<button class="btn" id="login-submit" type="submit">Sign in</button></form></div>';
    if (t === "house") $("house-body").innerHTML = ""; else $("mach-wrap").hidden = true;
    $("logout").hidden = true;
    $("login-form").onsubmit = function (e) {
      e.preventDefault();
      var v = $("tk").value;
      if (!v) { $("tk").focus(); return; }
      try { localStorage.setItem(KEY, v); } catch (er) { /* private mode */ }
      box.innerHTML = "";
      $("logout").hidden = false;
      load();
    };
    if (msg) $("tk").focus();
  }
  function clearLogin() { $("auth-house").innerHTML = ""; $("auth-machines").innerHTML = ""; }
  function signOut(msg) {
    try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    mdata = null;
    closeModal(true);
    showLogin(tab === "home" ? "house" : tab, msg);
  }
  $("logout").addEventListener("click", function () { signOut(); });

  // ---- House ----
  function row(k, v, chip) {
    return '<li><div class="row"><span class="k">' + esc(k) + '</span><span class="v">' + (chip || esc(v)) + "</span></div></li>";
  }
  function group(title, rows, foot) {
    return '<section class="sect"><h2 class="sec-h">' + esc(title) + '</h2><ul class="group">' + rows.join("") + "</ul>" + (foot ? '<p class="sec-f">' + esc(foot) + "</p>" : "") + "</section>";
  }
  function chip(text, color) { return '<span class="chip ' + (color || "") + '">' + esc(text) + "</span>"; }
  function houseHTML(h) {
    var d = h.details || {}, st = heroState(h);
    var out = '<div class="house-grid"><div class="hero house-hero" role="status"><div class="hero-top"><span class="kicker">Grid</span><span class="hero-ico" aria-hidden="true">' + ICON[st.cls] + '</span></div><div class="hero-main"><h2 class="hero-title">' + esc(st.title) + '</h2><div class="since">' + esc(sinceText(h)) + "</div></div></div>";
    out += group("Power", [
      row("Grid", "", st.cls === "on" ? chip("Connected", "green") : st.cls === "off" ? chip("Power cut", "orange") : chip("Unknown")),
      row("Battery", n(h.batteryPct, " %")),
      row("Runtime", h.runtimeMin == null ? "–" : mins(h.runtimeMin)),
      row("Load", n(h.loadW, " W")),
      row("Solar", n(h.solarW, " W"))
    ]);
    out += group("Grid", [row("Voltage", n(d.gridVolts, " V")), row("From grid", n(d.gridFromW, " W")), row("To grid", n(d.gridToW, " W"))]);
    out += group("Battery", [
      row("Voltage", n(d.batteryVolts, " V")), row("Capacity", n(d.batteryAh, " Ah")), row("Temperature", n(d.batteryTempC, " °C")),
      row("Power", n(d.batteryPowerW, " W")), row("Charged today", n(d.chargeTodayKwh, " kWh")), row("Discharged today", n(d.dischargeTodayKwh, " kWh"))
    ]);
    out += group("Today", [
      row("From grid", n(d.gridTodayKwh, " kWh")), row("Exported", n(d.exportTodayKwh, " kWh")), row("Solar", n(d.pvTodayKwh, " kWh")), row("Grid cost", h.gridCostToday || "–")
    ]);
    out += group("Geyser and tariff", [
      row("Geyser", "", d.geyserOn ? chip("On · " + n(d.geyserW, " W"), "orange") : chip("Off")),
      row("Tariff", pretty(d.tariffBlock))
    ]);
    if (h.people && h.people.length) out += group("People", h.people.map(function (p) { return row(p.name, "", chip(pretty(p.state), p.state === "home" ? "green" : "")); }));
    return out + "</div>";
  }

  // ---- Machines ----
  function meter(label, pct, text) {
    var p = pct == null ? 0 : Math.max(0, Math.min(100, pct));
    return '<div class="meter"><div class="meter-top"><span class="l">' + esc(label) + '</span><span class="v">' + esc(text) + '</span></div><div class="bar ' + (p > 90 ? "crit" : p > 75 ? "hot" : "") + '" role="progressbar" aria-label="' + esc(label) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(p) + '"><i style="width:' + p + '%"></i></div></div>';
  }
  function stat(l, v) { return '<div class="stat"><div class="l">' + esc(l) + '</div><div class="v">' + esc(v) + "</div></div>"; }
  function containerRow(c) {
    if (c.error) return '<li><div class="row err has-dot"><i class="dot exited"></i><div class="main crow"><span class="nm">' + esc(c.host) + '</span><span class="meta">' + esc(c.error) + "</span></div></div></li>";
    var cls = c.health === "unhealthy" ? "unhealthy" : c.state;
    var meta = esc(c.status) + (c.cpuPct != null ? " · " + esc(c.cpuPct) + " % CPU · " + esc(c.memMb) + " MB" : "");
    return '<li><button type="button" class="row crow has-dot" data-h="' + esc(c.host) + '" data-n="' + esc(c.name) + '" aria-haspopup="dialog"><i class="dot ' + esc(cls) + '"></i><span class="main"><span class="nm">' + esc(c.name) + '</span><span class="meta">' + meta + "</span></span>" + ICON.chev + "</button></li>";
  }
  function machinesHTML(m, q) {
    q = (q || "").trim().toLowerCase();
    var list = (m.containers || []).slice().sort(function (a, b) {
      return (a.state === "running") - (b.state === "running") || String(a.host).localeCompare(b.host) || String(a.name).localeCompare(b.name);
    });
    var match = function (c) { return !q || c.error ? !q : (c.name + " " + c.host + " " + (c.image || "") + " " + c.state + " " + (c.health || "")).toLowerCase().indexOf(q) >= 0; };
    var hosts = (m.machines || []).map(function (x) { return x.name; });
    list.forEach(function (c) { if (hosts.indexOf(c.host) < 0) hosts.push(c.host); });
    var shown = 0;
    var cols = hosts.map(function (host) {
      var x = (m.machines || []).filter(function (y) { return y.name === host; })[0];
      var cs = list.filter(function (c) { return c.host === host && match(c); });
      shown += cs.length;
      var card = "";
      if (x && !q) {
        card = '<section class="card mach"><div class="mach-h"><h2>' + esc(x.name) + "</h2>" + chip(x.up ? "Up" : "Down", x.up ? "green" : "red") + "</div>" +
          meter("CPU", x.cpuPct, n(x.cpuPct, " %")) + meter("Memory", x.memUsedPct, n(x.memUsedPct, " %") + " of " + n(x.memTotalGb, " GB")) +
          meter("Disk", x.diskUsedPct, n(x.diskUsedPct, " %") + " · " + n(x.diskFreeGb, " GB free")) +
          '<div class="stats">' + stat("Load", n(x.load1)) + stat("Temperature", n(x.tempC, " °C")) + stat("Uptime", fmtDur(x.uptimeS)) + "</div></section>";
      }
      if (!cs.length) return q ? "" : '<div class="mcol">' + card + "</div>";
      return '<div class="mcol">' + card + '<h3 class="sec-h">' + (q ? esc(host) + " · " : "Containers · ") + cs.length + '</h3><ul class="group">' + cs.map(containerRow).join("") + "</ul></div>";
    });
    if (q && !shown) return '<div class="empty">No containers match “' + esc(q) + "”.</div>";
    return '<div class="machines">' + cols.join("") + "</div>";
  }
  function renderMachines() {
    if (!mdata) return;
    $("mach-body").innerHTML = machinesHTML(mdata, $("search").value);
  }
  $("search").addEventListener("input", function () { $("search-clear").hidden = !this.value; renderMachines(); });
  $("search").addEventListener("keydown", function (e) { if (e.key === "Enter") this.blur(); });
  $("search-clear").addEventListener("click", function () { $("search").value = ""; this.hidden = true; renderMachines(); $("search").focus(); });
  $("mach-body").addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("button.crow") : null; if (!b) return;
    var c = (mdata && mdata.containers || []).filter(function (x) { return x.host === b.getAttribute("data-h") && x.name === b.getAttribute("data-n"); })[0];
    if (c) openSheet(c, b);
  });

  function loadAdmin(t) {
    if (!token()) { if (!$("login-form")) showLogin(t); return Promise.resolve(); }
    var seq = ++loadSeq;
    return getJSON(t === "house" ? "/api/house" : "/api/machines", true).then(function (d) {
      if (seq !== loadSeq || t !== tab) return;
      clearLogin();
      $("logout").hidden = false;
      if (t === "house") {
        if (d.onGrid !== undefined) setMood(heroState(d).cls);
        $("house-body").innerHTML = houseHTML(d);
      } else { mdata = d; $("mach-wrap").hidden = false; renderMachines(); }
    }).catch(function (e) {
      if (e.message === "401") return signOut("That token was not accepted.");
      if (t === tab) toast(e.message === "No connection" ? "Can't reach the house right now." : e.message, true);
    });
  }

  // ---- toast ----
  var toastT = null;
  function toast(msg, isErr) {
    var el = $("toast"); clearTimeout(toastT);
    el.textContent = msg; el.className = "toast" + (isErr ? " error" : "");
    requestAnimationFrame(function () { el.classList.add("show"); });
    toastT = setTimeout(function () { el.classList.remove("show"); }, isErr ? 5000 : 2800);
  }

  // ---- action sheet and alert ----
  var opener = null, openKind = null;
  function openModal(kind) {
    openKind = kind;
    $("modal").hidden = false; $("sheet").hidden = kind !== "sheet"; $("alert").hidden = kind !== "alert";
    requestAnimationFrame(function () { $("modal").classList.add("open"); });
  }
  function closeModal(quick) {
    if (!openKind) return;
    var m = $("modal"); openKind = null;
    m.classList.remove("open");
    var done = function () { if (!openKind) { m.hidden = true; $("sheet").hidden = true; $("alert").hidden = true; } };
    if (quick) done(); else setTimeout(done, 320);
    if (opener && document.body.contains(opener)) { try { opener.focus(); } catch (e) { /* gone */ } }
  }
  $("backdrop").addEventListener("click", function () { closeModal(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && openKind) closeModal(); });
  function sheetBtn(act, label, cls) { return '<button type="button" class="sheet-btn' + (cls ? " " + cls : "") + '" data-act="' + act + '">' + esc(label) + "</button>"; }
  function openSheet(c, from) {
    opener = from;
    var running = c.state === "running";
    var btns = running ? [sheetBtn("restart", "Restart")] : [sheetBtn("start", "Start")];
    if (running && !c.protected) btns.push(sheetBtn("stop", "Stop", "destructive"));
    $("sheet").innerHTML = '<div class="grabber"></div><div class="sheet-h"><h2 id="sheet-title">' + esc(c.name) + "</h2><p>" + esc(c.status || c.state) + " · on " + esc(c.host) + "</p></div>" +
      '<div class="sheet-list">' + btns.join("") + "</div>" + (c.protected ? '<p class="sec-f" style="text-align:center;margin:8px 0 0">Protected: the app can restart this but not stop it.</p>' : "") +
      '<div class="sheet-cancel"><button type="button" class="sheet-btn" data-act="cancel">Cancel</button></div>';
    openModal("sheet");
    $("sheet").onclick = function (e) {
      var b = e.target.closest ? e.target.closest("button[data-act]") : null; if (!b) return;
      var act = b.getAttribute("data-act");
      if (act === "cancel") return closeModal();
      if (act === "start") { closeModal(); return run(c, "start"); }
      confirmAct(c, act);
    };
    setTimeout(function () { var f = $("sheet").querySelector(".sheet-btn"); if (f) f.focus(); }, 60);
  }
  var VERB = { start: ["Start", "Starting", "started"], stop: ["Stop", "Stopping", "stopped"], restart: ["Restart", "Restarting", "restarted"] };
  function confirmAct(c, act) {
    var v = VERB[act];
    $("alert").innerHTML = '<div class="alert-body"><h2 id="alert-title">' + v[0] + " " + esc(c.name) + "?</h2><p id=\"alert-msg\">" + esc(c.name) + " on " + esc(c.host) + (act === "stop" ? " will stop until you start it again." : " will be briefly unavailable.") + "</p></div>" +
      '<div class="alert-btns"><button type="button" data-act="cancel">Cancel</button><button type="button" data-act="ok"' + (act === "stop" ? ' class="destructive"' : "") + ">" + v[0] + "</button></div>";
    $("sheet").hidden = true; $("alert").hidden = false; openKind = "alert";
    $("alert").onclick = function (e) {
      var b = e.target.closest ? e.target.closest("button[data-act]") : null; if (!b) return;
      closeModal();
      if (b.getAttribute("data-act") === "ok") run(c, act);
    };
    setTimeout(function () { var f = $("alert").querySelector("button"); if (f) f.focus(); }, 60);
  }
  function run(c, act) {
    var v = VERB[act];
    toast(v[1] + " " + c.name + "…");
    post("/api/containers/" + encodeURIComponent(c.host) + "/" + encodeURIComponent(c.name) + "/" + act).then(function () {
      toast(c.name + " " + v[2]); loadAdmin("machines");
    }).catch(function (e) { toast(e.message || "That didn't work", true); });
  }

  // ---- pull to refresh (Safari standalone has none) ----
  var pull = { y0: null, d: 0, busy: false };
  var ptr = $("ptr");
  function ptrSet(d) {
    var k = Math.min(1, d / 64);
    ptr.style.opacity = k; ptr.style.transform = "translateY(" + (d * 0.4 - 12) + "px) scale(" + (0.6 + 0.4 * k) + ") rotate(" + (d * 4) + "deg)";
  }
  function ptrReset() { ptr.style.opacity = ""; ptr.style.transform = ""; }
  document.addEventListener("touchstart", function (e) {
    if (pull.busy || openKind || (window.pageYOffset || 0) > 0 || e.touches.length !== 1) { pull.y0 = null; return; }
    pull.y0 = e.touches[0].clientY; pull.d = 0;
  }, { passive: true });
  document.addEventListener("touchmove", function (e) {
    if (pull.y0 == null) return;
    var d = e.touches[0].clientY - pull.y0;
    if ((window.pageYOffset || 0) > 0 || d <= 0) { pull.d = 0; ptrReset(); return; }
    pull.d = d * 0.55; ptrSet(pull.d);
  }, { passive: true });
  function pullEnd() {
    if (pull.y0 == null) return;
    var go = pull.d >= 56; pull.y0 = null;
    if (!go) { pull.d = 0; ptrReset(); return; }
    pull.busy = true; ptr.style.opacity = ""; ptr.style.transform = ""; ptr.classList.add("spin");
    var t0 = Date.now();
    Promise.resolve(load()).then(function () {}, function () {}).then(function () {
      setTimeout(function () { ptr.classList.remove("spin"); pull.busy = false; pull.d = 0; }, Math.max(0, 700 - (Date.now() - t0)));
    });
  }
  document.addEventListener("touchend", pullEnd, { passive: true });
  document.addEventListener("touchcancel", function () { pull.y0 = null; ptrReset(); }, { passive: true });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) load(); });

  // ---- start ----
  function reveal(isAdmin) {
    admin = isAdmin;
    root.setAttribute("data-nav", isAdmin ? "on" : "off");
    $("tabbar").hidden = !isAdmin;
    show(routeFromHash());
  }
  root.setAttribute("data-mood", "unknown");
  root.setAttribute("data-nav", "on");
  restoreLast();
  var healthDone = false; // Tabs appear once the server says this listener serves the admin routes.
  function healthResult(ok) { if (healthDone) return; healthDone = true; reveal(ok); }
  setTimeout(function () { healthResult(true); }, 3500);
  getJSON("/api/health").then(function (hh) { healthResult(hh.admin !== false); }).catch(function () { healthResult(true); });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(function () {});
})();
