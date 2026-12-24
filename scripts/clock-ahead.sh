#!/usr/bin/env bash
# Sets the system clock DAYS ahead of the real one, and puts it back (#3773, .github/workflows/clock-ahead.yml). It
# changes the machine's own clock, so it is for a CI runner (it uses sudo), never a person's computer.
#   bash scripts/clock-ahead.sh set <days>
#   bash scripts/clock-ahead.sh check   fails unless the clock is still DAYS ahead
#   bash scripts/clock-ahead.sh unset
# The clock itself moves, not a library that fakes it per process (libfaketime): every process then reads the same time,
# whatever environment a test starts it with (tests/get-machine.mjs starts its scripts with one of its own), and a file's
# times agree with it however they were written (tests/plugin-plan-card.test.mjs ages a file with os.utime).
# libfaketime also shares a lock between the processes it is loaded in, and a test that kills a process tree
# (tests/plugin-generated-media.test.mjs) can kill one holding it and hang the rest: seen on 2026-12-20, #3773.
# Time sync is stopped first, or it would set the clock back during the run; `unset` starts it again.
set -euo pipefail

mark=/run/clock-ahead
as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }
sync_services=(chrony chronyd systemd-timesyncd ntp ntpsec)

case "${1:-}" in
  set)
    days=${2:?usage: scripts/clock-ahead.sh set <days>}
    [[ $days =~ ^[1-9][0-9]*$ ]] || { echo "days is a whole number, not $days" >&2; exit 2; }
    # Set once: a second set would lose the real time the mark keeps for `unset`.
    [ ! -e "$mark" ] || { echo "the clock is already set ahead ($mark): unset it first" >&2; exit 1; }
    as_root timedatectl set-ntp false 2> /dev/null || true
    for service in "${sync_services[@]}"; do as_root systemctl stop "$service" 2> /dev/null || true; done
    real=$(date -u +%s)
    as_root date -u -s "@$(( real + days * 86400 ))" > /dev/null
    # The real time is kept with the machine's uptime then, which the clock's move leaves alone.
    echo "$days $real $(cut -d' ' -f1 /proc/uptime)" | as_root tee "$mark" > /dev/null
    bash "$0" check
    ;;
  check)
    # A clock that did not move would make every run green for nothing; one that a time sync set back during the run
    # would make it green for part of it. Node's clock is the one the tests read.
    read -r days real uptime < "$mark"
    node -e '
      const [days, real, uptime, now] = process.argv.slice(1).map(Number);
      const ahead = Date.now() / 1000 - (real + now - uptime);
      process.exit(Math.abs(ahead - days * 86400) < 600 ? 0 : 1);
    ' "$days" "$real" "$uptime" "$(cut -d' ' -f1 /proc/uptime)" \
      || { echo "::error::the clock is not $days days ahead: $(date -u)" >&2; exit 1; }
    echo "the clock is $days days ahead: $(date -u)"
    ;;
  unset)
    [ -e "$mark" ] || exit 0
    # Back to the real time: the one kept at `set`, moved on by the uptime since.
    read -r _ real uptime < "$mark"
    now=$(cut -d' ' -f1 /proc/uptime)
    as_root date -u -s "@$(( real + ${now%.*} - ${uptime%.*} ))" > /dev/null
    as_root rm -f "$mark"
    as_root timedatectl set-ntp true 2> /dev/null || true
    for service in "${sync_services[@]}"; do as_root systemctl start "$service" 2> /dev/null || true; done
    ;;
  *)
    echo 'usage: scripts/clock-ahead.sh set <days> | check | unset' >&2
    exit 2
    ;;
esac
