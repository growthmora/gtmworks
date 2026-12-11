#!/bin/sh
# The check of #823: the stack stands up, answers on both listeners, holds a slow Run open, and leaves nothing behind
# after a clean end or after an interrupt halfway, and (#2556) refuses a second stack of a name that is held without
# touching the first, while a stack of another name runs beside it.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
left() { { docker ps -a --format '{{.Names}}'; docker volume ls --format '{{.Name}}'; docker network ls --format '{{.Name}}'; } | grep -c "^probe-$1-" || true; }

sh "$HERE/stack.sh" run stack-check node "$HERE/check.mjs"
echo "left after a clean end: $(left stack-check)"
[ "$(left stack-check)" = 0 ] || { echo "the stack left something behind" >&2; exit 1; }

# Interrupted halfway: the stack is up and its command is running when the run is stopped.
sh "$HERE/stack.sh" run stack-stop sleep 600 &
pid=$!
until docker ps --format '{{.Names}}' | grep -q '^probe-stack-stop-engine$' && [ -f "${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/stack-stop.env" ]; do sleep 1; done
sleep 1
kill -INT "$pid" 2>/dev/null || true
kill -TERM "$pid" 2>/dev/null || true
wait "$pid" || true
echo "left after an interrupt: $(left stack-stop)"
[ "$(left stack-stop)" = 0 ] || { echo "the interrupted stack left something behind" >&2; exit 1; }
# Concurrent (#2556): a second stack of a held name leaves the first intact, a `down` after its refusal removes nothing
# of the first's, and a stack of another name gets a /24 of its own. A second shell stands in for the second
# invocation: a stack left up is held by the shell that left it, a run by its own process.
STATE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
REFUSED=75
snapshot() { for what in "ps -aq" "volume ls -q" "network ls -q"; do docker $what --filter "name=^probe-$1-"; done | sort | tr '\n' ' '; }
refused() {
  code=$(sh -c 'sh "$0" "$@" >/dev/null 2>&1; echo $?' "$HERE/stack.sh" "$@") || true
  [ "$code" = "$REFUSED" ] || { echo "'$*' on a held name exited $code, not $REFUSED" >&2; exit 1; }
}
# The run's holder stops first (and is reaped, so its own cleanup is done), then each stack comes down, none skipped
# because another failed.
cleanup() {
  if [ -n "${holder:-}" ]; then kill "$holder" 2>/dev/null || true; wait "$holder" 2>/dev/null || true; fi
  sh "$HERE/stack.sh" down stack-held >/dev/null 2>&1 || true
  sh "$HERE/stack.sh" down stack-beside >/dev/null 2>&1 || true
}
trap cleanup EXIT

# A stack left up (up) ...
sh "$HERE/stack.sh" up stack-held >/dev/null
before=$(snapshot stack-held)
[ -n "$before" ] || { echo "the first stack made nothing" >&2; exit 1; }
refused up stack-held; refused run stack-held true; refused down stack-held
[ "$before" = "$(snapshot stack-held)" ] || { echo "a refused invocation changed the first stack" >&2; exit 1; }
[ -f "$STATE_DIR/stack-held.env" ] || { echo "a refused invocation removed the first stack's env file" >&2; exit 1; }
echo "a second stack of a name left up was refused and the first is intact"
# Its own host ports, for a run with STACK_PUBLISH=1 (the launcher ignores them otherwise).
STACK_RUN_PORT=18643 STACK_MANAGE_PORT=19120 STACK_MODEL_PORT=18081 sh "$HERE/stack.sh" up stack-beside >/dev/null
a=$(docker network inspect -f '{{(index .IPAM.Config 0).Subnet}}' probe-stack-held-net)
b=$(docker network inspect -f '{{(index .IPAM.Config 0).Subnet}}' probe-stack-beside-net)
[ "$a" != "$b" ] || { echo "two stacks share the subnet $a" >&2; exit 1; }
echo "two stacks side by side: $a and $b"
sh "$HERE/stack.sh" down stack-beside >/dev/null
[ "$(left stack-beside)" = 0 ] || { echo "down left the other stack's resources" >&2; exit 1; }
[ "$before" = "$(snapshot stack-held)" ] || { echo "down of one stack removed another's" >&2; exit 1; }
sh "$HERE/stack.sh" down stack-held >/dev/null
[ "$(left stack-held)" = 0 ] || { echo "down left something behind" >&2; exit 1; }

# ... and a stack of a run still going: its command says when the start is over, and the run is watched while we wait.
started="$STATE_DIR/stack-held.started"; log="$STATE_DIR/stack-held.run.log"; rm -f "$started"
sh "$HERE/stack.sh" run stack-held sh -c 'touch "$1"; sleep 600' _ "$started" >"$log" 2>&1 &
holder=$!
waited=0
until [ -f "$started" ]; do
  kill -0 "$holder" 2>/dev/null || { echo "the run of stack-held ended before it started:" >&2; tail -20 "$log" >&2; exit 1; }
  waited=$((waited + 1))
  [ "$waited" -le 300 ] || { echo "the run of stack-held did not start in 5 minutes:" >&2; tail -20 "$log" >&2; exit 1; }
  sleep 1
done
before=$(snapshot stack-held)
refused run stack-held true; refused up stack-held; refused down stack-held
[ "$before" = "$(snapshot stack-held)" ] || { echo "a refused invocation changed the running stack" >&2; exit 1; }
docker ps --format '{{.Names}}' | grep -q '^probe-stack-held-engine$' || { echo "the running stack's Engine is gone" >&2; exit 1; }
echo "a second stack of a name still running was refused and the first is intact"
kill -TERM "$holder"; wait "$holder" || true; rm -f "$started" "$log"
[ "$(left stack-held)" = 0 ] || { echo "the ended run left something behind" >&2; exit 1; }
trap - EXIT
echo "stack check passed"
