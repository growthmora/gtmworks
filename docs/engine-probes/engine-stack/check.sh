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
# Concurrent: a second stack of one name leaves the first intact, a `down` after its refusal removes nothing of the
# first's, and a stack of another name gets a /24 of its own.
STATE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
sh "$HERE/stack.sh" up stack-held >/dev/null
trap 'sh "$HERE/stack.sh" down stack-held >/dev/null 2>&1; sh "$HERE/stack.sh" down stack-beside >/dev/null 2>&1' EXIT
before=$(for k in "docker ps -aq --filter name=^probe-stack-held-" "docker volume ls -q --filter name=^probe-stack-held-" "docker network ls -q --filter name=^probe-stack-held-"; do $k; done | sort | tr '\n' ' ')
[ -n "$before" ] || { echo "the first stack made nothing" >&2; exit 1; }
# A second shell stands in for the second invocation: the stack is held by the shell that left it up.
for second in "up stack-held" "run stack-held true" "down stack-held"; do
  # shellcheck disable=SC2086
  if code=$(sh -c 'sh "$0" "$@" >/dev/null 2>&1; echo $?' "$HERE/stack.sh" $second); then :; fi
  [ "$code" = 75 ] || { echo "'$second' on a held name exited $code, not 75" >&2; exit 1; }
done
after=$(for k in "docker ps -aq --filter name=^probe-stack-held-" "docker volume ls -q --filter name=^probe-stack-held-" "docker network ls -q --filter name=^probe-stack-held-"; do $k; done | sort | tr '\n' ' ')
[ "$before" = "$after" ] || { echo "a refused invocation changed the first stack: $before -> $after" >&2; exit 1; }
[ -f "$STATE_DIR/stack-held.env" ] || { echo "a refused invocation removed the first stack's env file" >&2; exit 1; }
echo "a second stack of a held name was refused and the first is intact"
sh "$HERE/stack.sh" up stack-beside >/dev/null
a=$(docker network inspect -f '{{(index .IPAM.Config 0).Subnet}}' probe-stack-held-net)
b=$(docker network inspect -f '{{(index .IPAM.Config 0).Subnet}}' probe-stack-beside-net)
[ "$a" != "$b" ] || { echo "two stacks share the subnet $a" >&2; exit 1; }
echo "two stacks side by side: $a and $b"
sh "$HERE/stack.sh" down stack-beside >/dev/null
[ "$(left stack-beside)" = 0 ] || { echo "down left the other stack's resources" >&2; exit 1; }
[ "$(docker ps -aq --filter name=^probe-stack-held- | wc -l)" -gt 0 ] || { echo "down of one stack removed another's" >&2; exit 1; }
sh "$HERE/stack.sh" down stack-held >/dev/null
trap - EXIT
echo "left after down: $(left stack-held)"
[ "$(left stack-held)" = 0 ] || { echo "down left something behind" >&2; exit 1; }
echo "stack check passed"
