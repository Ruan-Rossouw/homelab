#!/bin/bash
# Runs the watchdog against a fake /sys with stubbed ping, systemctl and pgrep,
# so nothing on this machine is reset or restarted.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir -p "$t/bin" "$t/sys/bus/usb/devices/2-1/2-1:1.0" "$t/sys/bus/usb/drivers/r8152" \
  "$t/sys/class/net/eth9" "$t/sys/class/power_supply/ADP1" "$t/text"
ln -s "$t/sys/bus/usb/devices/2-1/2-1:1.0" "$t/sys/class/net/eth9/device"
ln -s "$t/sys/bus/usb/drivers/r8152" "$t/sys/bus/usb/devices/2-1/2-1:1.0/driver"
echo 1 > "$t/sys/bus/usb/devices/2-1/authorized"
# shellcheck disable=SC2016
printf '#!/bin/sh\nexit $(cat %s/ping)\n' "$t" > "$t/bin/ping"
# shellcheck disable=SC2016 # the stubs expand these when they run, not now
# The stub only records what it was asked to do.
printf '#!/bin/sh\n[ "$1" = is-active ] && exit 1\necho "$1" >> %s/calls\n' "$t" > "$t/bin/systemctl"
printf '#!/bin/sh\nexit 1\n' > "$t/bin/pgrep"
chmod +x "$t/bin/"*

failed=0
run() { # <times>
  for _ in $(seq "$1"); do
    PATH="$t/bin:$PATH" SYS="$t/sys" STATE_DIR="$t/state" RUN_DIR="$t/run" \
      TEXTFILE_DIR="$t/text" REPLUG_WAIT=0 bash "$here/net-watchdog.sh" >/dev/null
  done
}
value() { cat "$1" 2>/dev/null || echo 0; }
restarts() { if [ -f "$t/calls" ]; then wc -l < "$t/calls"; else echo 0; fi; }
expect() { # <what> <got> <want>
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got $2, want $3"; failed=1; fi
}

echo 1 > "$t/sys/class/power_supply/ADP1/online"
echo 0 > "$t/ping"; run 3
expect "healthy network: nothing happens" "$(value "$t/state/reset_count")/$(restarts)" 0/0
echo 1 > "$t/ping"; run 2
expect "two failures: still waiting" "$(value "$t/state/reset_count")" 0
run 1
expect "third failure: adapter reset" "$(value "$t/state/reset_count")" 1
expect "adapter left switched on" "$(value "$t/sys/bus/usb/devices/2-1/authorized")" 1
run 6
expect "reset repeats, no restart yet" "$(value "$t/state/reset_count")/$(restarts)" 2/0
run 1
expect "tenth failure on mains: restart" "$(restarts)" 1
rm -rf "${t:?}/run"; run 12
expect "no second restart within the hour" "$(restarts)" 1
rm -rf "${t:?}/run" "$t/state" "$t/calls"
echo 0 > "$t/sys/class/power_supply/ADP1/online"; run 30
expect "on battery: never restarts" "$(restarts)" 0
echo 1 > "$t/sys/class/power_supply/ADP1/online"
old=$(( $(date +%s) - 7200 ))
printf '%s\n%s\n%s\n' "$old" "$old" "$old" > "$t/state/restarts"; run 1
expect "three restarts in a day: stop" "$(restarts)" 0
echo 0 > "$t/ping"; run 1
expect "recovery clears the failure count" "$(value "$t/run/fails")" 0
exit $failed
