# Frameo Wall Panel

A cheap Frameo digital photo frame (Bozztek CPF1011, Rockchip RK3126C,
Android 7.1.2, 1 GB RAM, 1280x800) repurposed as a Home Assistant
dashboard panel. This is not a Docker service, so it lives under
`devices/` instead of `services/`: there is no `compose.yml`, and the
"deployment" is an APK installed over USB.

It depends on three things on the Dell (primary node, `192.168.68.110`): Home
Assistant, Caddy for `home-assistant.home`, and AdGuard for the name. If the
Dell is down, the panel has nothing to show.

## What It Is

A ~17 KB native Android app (`app/`): one full-screen `WebView` that loads
the wall panel page at `https://hub.home/tablet` (the Hub, `services/hub`; before
2026-12 it loaded `https://home-assistant.home/wall-panel/panel`), keeps the screen on, retries when HA is
unreachable, and registers as a home app so it launches at boot. No third
party kiosk app, no Play Store, no root, no flashing.

It was chosen over Fully Kiosk Browser because the frame is 32-bit ARM
(`armeabi-v7a`) with no Play Store, and a plain Java app has no native
code to match against the ABI.

## Decisions Worth Knowing

- **No flashing.** A full firmware replacement was investigated (the
  partition layout is standard Rockchip and a maskrom/loader path exists),
  and a full read-only backup was taken first. It turned out to be
  unnecessary: setting the app as the default home app is enough, and the
  frame boots straight into the dashboard.
- **TLS trust is app-local.** `home-assistant.home` uses a mkcert
  certificate. `build.sh` bundles only mkcert's **public** root CA into the
  APK (`res/raw/`, gitignored); the frame's system trust store is
  unchanged and the private CA key is never copied anywhere. The app
  refuses every other certificate error.
- **Frameo's own app is disabled, not removed.** `pm disable-user` is fully
  reversible with `pm enable`.

## Build

Needs `openjdk@17`, the Android SDK (`platforms;android-25`,
`build-tools;34.0.0`) and `mkcert`. No Gradle.

```bash
./app/build.sh   # produces app/kiosk.apk (gitignored)
```

The first build generates `app/debug.keystore` (gitignored). Never commit
it. To point the panel at a different dashboard, change `kiosk_url` in
`app/res/values/strings.xml` and rebuild.

## Install

```bash
adb -s <serial> install -r app/kiosk.apk
adb -s <serial> shell pm disable-user --user 0 net.frameo.frame
```

Then press Home on the frame and, in the "Select a Home app" chooser, pick
**Dashboard** and tap **Always**. Wait about two seconds after selecting
before tapping Always: the buttons are disabled at first.
`cmd package set-home-activity` does **not** survive a reboot, so the
on-screen chooser is the only reliable way. Sign in on the frame's
touchscreen with a dedicated **non-admin** HA user.

## Backlight Bridge

The app exposes `window.KioskBridge` to the dashboard so the
[wall-panel card](../../services/home-assistant/README.md#stage-5-wall-panel--scene-driven-display-card)
can set the screen brightness per scene:

- `KioskBridge.setBrightness(level)` — `level` 0.0–1.0, applied as a
  per-window override.
- `KioskBridge.version()` — currently `1`.

It only acts while the page on screen is served from the configured HA
host, so no other page the WebView visits can drive the screen. Android
clamps the backlight to the panel's own floor, which on this frame is
10/255 (about 4%): `Settings` brightness values of 0, 1 and 5 all read
back as 10. "Black at minimum" is therefore a faint glow, not off. A true
off would need the app to be a device administrator (`lockNow()`), and
waking it would then depend on HA reaching the app with the screen off;
not built.

Signing: `build.sh` generates `app/debug.keystore` on first run. An
install over an existing one only works if it is signed with the **same**
key, otherwise Android refuses it (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`)
and the only way forward is an uninstall, which also wipes the panel's HA
login. Keep that keystore somewhere safe outside the repo.

## Wireless ADB (screen off/on from Home Assistant)

With root, `setprop persist.internet.adb.enable 1` makes adbd listen on
TCP 5555 after every boot (the vendor `init.rk30board.rc` reads this
property, not `persist.adb.tcp.port`). Add the Home Assistant key's public
half to `/data/misc/adb/adb_keys` (one key per line). Then
`input keyevent 223` turns the display off and `224` on.

By default Android 7 lets Wi-Fi sleep some time after the screen goes off.
The frame then drops off the network (about 19 minutes in, when measured), so
screen-on commands are lost and Home Assistant reports it unreachable. Turn
that off once:

```bash
adb -s <serial> shell settings put global wifi_sleep_policy 2
```

`2` means never sleep; `0` is the value this frame had before. With `2` the
frame answered on port 5555 at every check, once a minute, for 35 minutes
with the screen off, and then woke on command. Re-check the value after a
factory reset.

### After a Power Cut

The frame boots with its clock at 1 January until it has synced, so the first
page load can fail the certificate date check. The app only retries network
errors, not certificate errors, and stays black. The `wall_panel_reload`
automation restarts the app two minutes after the frame reconnects.

### When the Page Stops

The page on the panel reports to the Hub every minute. If the screen is on and
nothing has arrived for five minutes, the `wall_panel_page_watchdog` automation
restarts the app, up to three times, and only then sends an alert.

### When the Screen Stays On

A black but lit screen at night is the card's sleep scene: the display itself
was not switched off. Check `media_player.wall_panel_adb` in Home Assistant. If
it is unavailable while the frame answers ping and port 5555 is open, ADB on the
frame has hung: unplug the frame and plug it in again, then reload the Android
Debug Bridge integration (seen 2026-12-21). A second ADB client times out while
Home Assistant holds the connection, so test with Home Assistant, not beside it.
The "wall panel unreachable" alert reports an outage of ten minutes.

## Network: Static IP, Not a DHCP Reservation

The frame joins the `M&R_IoT` network. Its Wi-Fi driver picks a **random MAC
address on every boot** (a pinned `wifimac.txt` is ignored), so a router
reservation can never match. Set a static IP on the frame itself instead:
Settings > Wi-Fi > long-press the network > Modify network > Advanced >
IP settings: Static. Current values: IP `192.168.68.201`, gateway
`192.168.68.1`, prefix 24, DNS `192.168.68.110` (the Dell's AdGuard, which
answers the `.home` names the dashboard needs). The second AdGuard on the Mac
isn't set here, and the firewall below would block it. Leave the password as "(unchanged)".
After saving, toggle Wi-Fi once (`svc wifi disable; svc wifi enable` as root)
if the default route is missing. The Home Assistant ADB integration connects
to that address.

## Updaters and Egress Firewall

Disabled (reversible with `pm enable`): `com.adups.fota`,
`com.adups.fota.sysoper` and `android.rockchip.update.service`; Android's
captive-portal check is off (`captive_portal_detection_enabled 0`), as the
frame can no longer reach the internet.

The router (a TP-Link Deco) cannot restrict one device's outbound traffic, so
the frame does it itself: `firewall.sh` (stored on the frame at
`/data/local/wp-firewall.sh`) allows over Wi-Fi only the two homelab
machines (`192.168.68.114`, the Mac: Caddy, Home Assistant, AdGuard DNS;
`192.168.68.110`, the Dell: Jellyfin, AdGuard DNS), the router, DHCP and NTP,
and drops everything else, IPv6 included. The Mac was added on 2026-12-18,
when Caddy moved there. The rules vanish on
reboot; the `wall_panel_firewall` automation in
`services/home-assistant/packages/wall_panel_power.yaml` re-applies them when
the frame reconnects. To change the rules, edit `firewall.sh` and push it to
the frame (`adb push` to `/sdcard`, then `su -c cp` to
`/data/local/wp-firewall.sh`).

## Revert

```bash
adb -s <serial> shell pm enable net.frameo.frame
adb -s <serial> uninstall com.local.kiosk
```

## Security Notes

Read this before treating the frame as trusted. It is a consumer device
running an unpatched OS.

- Android 7.1.2 on a 3.10 kernel: no security updates, and a `su` binary
  is present in `/system/xbin`.
- The vendor updater (`com.adups.fota`) cannot be audited, so it is disabled
  (see "Updaters and Egress Firewall" above).
- The frame holds a Home Assistant login token. Use a dedicated non-admin
  user so a lost or compromised frame cannot change the system.
- Blocking outbound traffic on the router would be the strongest control, but
  the Deco can't do that for one device, so the frame's own firewall does it.

## Operational Notes

- The 1 GB RAM is tight but workable with Frameo disabled (roughly 500 MB
  free including cache). Keep the panel's dashboard view light: heavy
  history graphs and live camera streams will lag on this CPU.
- Stock firmware images (all partitions except `userdata`) were backed up
  to local storage outside this repository. They are proprietary vendor
  firmware and do not belong in Git.
- Sounds are silenced on the frame: the system sound settings plus the
  stock keyboard's `sound_on=false` preference.
