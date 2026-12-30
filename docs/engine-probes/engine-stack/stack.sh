#!/bin/sh
# A throwaway Engine for the probes of spec #822 (#823): the pinned official Hermes image, unmodified and never built
# here, started as scripts/engine-template.yml starts an install's Engine, pointed at a fake model provider
# (fake-model.mjs) beside it, on a network of its own with no route out. Nothing of an install is touched: no
# database, no sign-in, no gateway, and no port is published on the host (the host reaches the bridge addresses).
#
#   sh docs/engine-probes/engine-stack/stack.sh up <name>          stand it up, print what runs, write <name>.env
#   sh docs/engine-probes/engine-stack/stack.sh down <name>        remove every container, volume and network it made
#   sh docs/engine-probes/engine-stack/stack.sh run <name> <cmd>   up, run <cmd> with the stack's env, then down,
#                                                                  also when <cmd> fails or the run is interrupted
#   sh docs/engine-probes/engine-stack/stack.sh exec <name> <cmd>  run <cmd> against a stack that is up, and leave it up
#   sh docs/engine-probes/engine-stack/stack.sh check              the ticket's own check (#823)
#
# KEEP=1 with run leaves the stack up afterwards (for exec, then down).
#
# Concurrent runs (#2556): a stack name is held exclusively while its stack lives. Every resource is named by the
# name alone (probe-<name>-…, <name>.env), so two stacks of one name cannot exist side by side; the second invocation
# (up or run) therefore refuses at once, touches nothing of the first's, and exits 75 with a message. A name is held
# while its up/run process lives, and, for a stack left up (up, or run with KEEP=1), while the shell that left it lives;
# a stack whose holder is gone is stale, and the next up or run of that name removes it, as it always did. Different
# names run side by side: each takes a /24 no other network of the daemon holds. down <name> likewise refuses a stack
# another invocation holds (FORCE=1 removes it anyway), and takes the name while it removes. The shell that left a stack
# up clears it with down; an up or run of that name from that shell is refused until it is down. A wrapper that traps
# `down` after a refused `up` is safe when the stack belongs to another shell: that `down` is refused too. In the shell
# that left the stack up it is not (that is who `down` clears for), so a wrapper arms its `down` only after its own `up`
# has succeeded. The lock is a file in STACK_STATE, so invocations that share a daemon share one STACK_STATE.
# With STACK_PUBLISH=1 the host ports are fixed (STACK_RUN_PORT, STACK_MANAGE_PORT, STACK_MODEL_PORT): two such stacks
# at once need different ports.
#
# The env file (and the environment <cmd> gets) holds ENGINE_RUN (the Run API), ENGINE_MANAGE (the management
# listener), ENGINE_KEY (the key this command made), ENGINE_CONTAINER, ENGINE_VOLUME, ENGINE_NETWORK, ENGINE_IMAGE.
# STACK_SUBNET picks the /24 (default: a free one, tried from a start the name gives); STACK_ENV adds `-e KEY=VALUE`
# lines to the Engine's start (one per line), and STACK_MOUNTS adds `-v` lines, for a probe that needs a file in place before the Engine starts.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
# The one place the Engine release is pinned: read from the install's own template, never written here.
ENGINE=$(sed -n 's/^ *image: \(nousresearch\/hermes-agent:[^ ]*\)$/\1/p' "$REPO/scripts/engine-template.yml" | head -1)
[ -n "$ENGINE" ] || { echo "no Engine image pinned in scripts/engine-template.yml" >&2; exit 1; }
NODE=node:22.14.0-alpine3.21
# The /24 the caller asked for, kept apart from the one a stack picks, which names() derives again on every call.
GIVEN_SUBNET=${STACK_SUBNET:-}
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}

names() {
  NAME=$1
  case "$NAME" in *[!a-z0-9-]* | '') echo "a stack name is lowercase letters, digits and dashes: $NAME" >&2; exit 2;; esac
  NET=probe-$NAME-net
  VOL=probe-$NAME-data
  ENG=probe-$NAME-engine
  MODEL=probe-$NAME-model
  LOCK=$STATE/$NAME.lock
  SUBNET_START=$(( $(printf '%s' "$NAME" | cksum | cut -d' ' -f1) % 200 ))
  STACK_SUBNET=${GIVEN_SUBNET:-172.29.$((SUBNET_START + 20))}
  addresses
  ENV_FILE=$STATE/$NAME.env
}

# Everything that follows from the /24: the addresses the stack's containers take.
addresses() {
  ENGINE_IP=$STACK_SUBNET.10
  MODEL_IP=$STACK_SUBNET.20
  # Rootless Docker gives an `--internal` network no route from the host, so a probe that speaks to its Engine and its
  # fake model from the host publishes their ports on loopback instead (STACK_PUBLISH=1). On a rootful daemon the
  # default keeps the addresses the stack's own network gives them.
  if [ "${STACK_PUBLISH:-0}" = 1 ]; then
    RUN_PORT=${STACK_RUN_PORT:-18642}; MANAGE_PORT=${STACK_MANAGE_PORT:-19119}; MODEL_PORT=${STACK_MODEL_PORT:-18080}
    RUN_ADDRESS=http://127.0.0.1:$RUN_PORT; MANAGE_ADDRESS=http://127.0.0.1:$MANAGE_PORT; MODEL_ADDRESS=http://127.0.0.1:$MODEL_PORT
  else
    RUN_ADDRESS=http://$ENGINE_IP:8642; MANAGE_ADDRESS=http://$ENGINE_IP:9119; MODEL_ADDRESS=http://$MODEL_IP:8080
  fi
}

# A /24 for this stack: with none given, the first (from the name's own start) that no other network of the daemon
# holds, so stacks of different names never share one. The daemon refuses an overlapping pool, which is the check.
create_network() {
  if [ -n "$GIVEN_SUBNET" ]; then
    # shellcheck disable=SC2086
    docker network create $NET_FLAG --subnet "$STACK_SUBNET.0/24" "$NET" >/dev/null
    return
  fi
  i=0
  while [ "$i" -lt 200 ]; do
    STACK_SUBNET=172.29.$(( (SUBNET_START + i) % 200 + 20 ))
    # shellcheck disable=SC2086
    if err=$(docker network create $NET_FLAG --subnet "$STACK_SUBNET.0/24" "$NET" 2>&1 >/dev/null); then addresses; return; fi
    case "$err" in *overlap*) i=$((i + 1));; *) echo "$err" >&2; return 1;; esac
  done
  echo "no free 172.29.x.0/24 is left on this daemon" >&2
  return 1
}

# The lock of a name: a file of four lines. pid (the up/run process), keeper (the shell that started it), kept (1 once
# the stack is meant to outlive the process) and token (one per acquisition, so what is cleaned up at the end is only
# what this acquisition took). Written whole and moved into place, so a reader never sees half of it.
alive() { [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null; }
write_lock() {
  tmp=$(mktemp "$STATE/.lock.XXXXXX")
  printf '%s\n%s\n%s\n%s\n' "$$" "$PPID" "$1" "$TOKEN" > "$tmp"
  mv -f "$tmp" "$LOCK"
}
# 0 when this invocation's acquisition is still the lock's: a FORCE=1 down may have taken the name from it.
owns() {
  [ -f "$LOCK" ] || return 1
  { read -r _; read -r _; read -r _; read -r l_token; } < "$LOCK" || true
  [ "${l_token:-}" = "$TOKEN" ]
}
# 0 when another invocation holds NAME: its up/run process lives, or it left the stack up and its shell lives. The shell
# that left a stack up may clear it with down (KEEPER_CLEARS=1) but never replace it by an up or a run.
held() {
  [ -f "$LOCK" ] || return 1
  { read -r l_pid; read -r l_keeper; read -r l_kept; } < "$LOCK" || true
  if [ "${l_pid:-}" != "$$" ] && alive "${l_pid:-}"; then HELD_BY="a run of it (pid $l_pid)"; return 0; fi
  if [ "${l_kept:-0}" = 1 ] && alive "${l_keeper:-}" && { [ "${KEEPER_CLEARS:-0}" != 1 ] || [ "$l_keeper" != "$PPID" ]; }; then
    HELD_BY="a stack left up from pid $l_keeper"
    return 0
  fi
  return 1
}
refuse() {
  echo "stack $NAME is held by $HELD_BY: pick another name, wait for it, or remove it with 'stack.sh down $NAME' once it is done" >&2
  exit 75
}
acquire() {
  mkdir -p "$STATE"
  TOKEN=$$-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
  mine=$(mktemp "$STATE/.lock.XXXXXX")
  printf '%s\n%s\n0\n%s\n' "$$" "$PPID" "$TOKEN" > "$mine"
  tries=10
  while [ "$tries" -gt 0 ]; do
    # A hard link is the atomic create: it fails when the lock exists.
    if ln "$mine" "$LOCK" 2>/dev/null; then rm -f "$mine"; return 0; fi
    seen=$(cat "$LOCK" 2>/dev/null || true)
    if held; then rm -f "$mine"; refuse; fi
    # Stale. Clearing it and taking it is one step under a mutex (mkdir is atomic), and only the very record judged stale
    # is cleared: a lock another invocation made since is a different record, and is left alone.
    if mkdir "$LOCK.reap" 2>/dev/null; then
      if [ -n "$seen" ] && [ "$(cat "$LOCK" 2>/dev/null || true)" = "$seen" ] && ! held; then rm -f "$LOCK"; fi
      if ln "$mine" "$LOCK" 2>/dev/null; then rmdir "$LOCK.reap"; rm -f "$mine"; return 0; fi
      rmdir "$LOCK.reap"
    else
      sleep 1
    fi
    tries=$((tries - 1))
  done
  rm -f "$mine"
  HELD_BY="another invocation starting at the same moment (or a killed one's $LOCK.reap, which can be removed)"
  refuse
}

# Everything this name made, and nothing of another name: its containers, volume, networks and env file.
remove_stack() {
  names "$1"
  # Every container of this stack, a probe's own helpers (probe-<name>-…) included.
  docker ps -aq --filter "name=^probe-$NAME-" | xargs -r docker rm -f >/dev/null 2>&1 || true
  docker volume rm "$VOL" >/dev/null 2>&1 || true
  docker network ls -q --filter "name=^probe-$NAME-" | xargs -r docker network rm >/dev/null 2>&1 || true
  rm -f "$ENV_FILE"
}

# What an invocation that holds the name does at its end: remove the stack and let go of the name. One whose name was
# taken from it (FORCE=1 down) removes nothing: what is there now is its replacement's.
teardown() {
  names "$1"
  owns || return 0
  remove_stack "$1"
  rm -f "$LOCK"
}

# The command takes the name for the length of its removal, as up does: it refuses a stack another invocation holds,
# so a trap that runs it after a refused start removes nothing, and nothing can take the name while it removes.
down() {
  names "$1"
  if [ "${FORCE:-0}" = 1 ]; then rm -f "$LOCK"; fi
  KEEPER_CLEARS=1
  acquire
  teardown "$1"
}

up() {
  names "$1"
  # Taking the name first: a second stack of this name stops here, before it removes or creates anything. Whatever a
  # stale holder left is removed next, and a start that fails removes what it made.
  acquire
  remove_stack "$1"
  if [ "${KEEP:-0}" = 1 ]; then trap - EXIT; else trap 'teardown "$NAME"' EXIT; fi
  docker image inspect "$ENGINE" >/dev/null 2>&1 || docker pull -q "$ENGINE" >/dev/null
  docker image inspect "$NODE" >/dev/null 2>&1 || docker pull -q "$NODE" >/dev/null
  KEY=probe-$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
  # No route out: the Engine reaches the fake model on this network and nothing else (ADR 0018). A rootless Docker gives
  # an internal network no host route and no published port, so a probe run on one sets STACK_INTERNAL=0 and
  # STACK_PUBLISH=1: the Engine reaches its fake model as an install's does, and the probe reaches it on loopback.
  NET_FLAG=--internal
  if [ "${STACK_INTERNAL:-1}" = 0 ]; then NET_FLAG=; fi
  create_network
  docker volume create "$VOL" >/dev/null
  MODEL_PORTS=
  if [ "${STACK_PUBLISH:-0}" = 1 ]; then MODEL_PORTS="-p 127.0.0.1:$MODEL_PORT:8080"; fi
  # A probe that must see a tool's own temporary file before the tool deletes it sets AUX_DELAY_MS: the fake model then
  # holds its answer to a no-tools call (the aux model of vision and video) that long. Unset or 0 answers at once.
  # SUMMARY_PACE makes it write a compaction's summary as long as a live Agent's, at that many tokens a second (#5310).
  MODEL_ENV="-e AUX_DELAY_MS=${AUX_DELAY_MS:-0} -e SUMMARY_PACE=${SUMMARY_PACE:-0}"
  # shellcheck disable=SC2086
  docker run -d --name "$MODEL" --network "$NET" --ip "$MODEL_IP" --network-alias fake-model $MODEL_PORTS $MODEL_ENV \
    -v "$HERE/fake-model.mjs:/fake-model.mjs:ro" "$NODE" node /fake-model.mjs >/dev/null
  extra=$(mktemp)
  printf '%s\n' "${STACK_ENV:-}" | while IFS= read -r line; do if [ -n "$line" ]; then printf -- '-e\n%s\n' "$line"; fi; done > "$extra"
  printf '%s\n' "${STACK_MOUNTS:-}" | while IFS= read -r line; do if [ -n "$line" ]; then printf -- '-v\n%s\n' "$line"; fi; done >> "$extra"
  # The install's Engine environment (scripts/engine-template.yml), with the listeners bound to this network's address.
  ENGINE_PORTS=
  if [ "${STACK_PUBLISH:-0}" = 1 ]; then ENGINE_PORTS="-p 127.0.0.1:$RUN_PORT:8642 -p 127.0.0.1:$MANAGE_PORT:9119"; fi
  # shellcheck disable=SC2086
  set -- -d --name "$ENG" --network "$NET" --ip "$ENGINE_IP" $ENGINE_PORTS \
    -e API_SERVER_PORT=8642 -e API_SERVER_HOST="$ENGINE_IP" -e API_SERVER_KEY="$KEY" \
    -e HERMES_DASHBOARD=1 -e HERMES_DASHBOARD_HOST="$ENGINE_IP" -e HERMES_DASHBOARD_SESSION_TOKEN="$KEY" \
    -e HERMES_DASHBOARD_PUBLIC_URL="$MANAGE_ADDRESS" -e HERMES_WRITE_SAFE_ROOT=/work \
    -v "$VOL:/opt/data"
  while IFS= read -r flag && IFS= read -r value; do set -- "$@" "$flag" "$value"; done < "$extra"
  rm -f "$extra"
  docker run "$@" "$ENGINE" sh -ec 'exec hermes gateway run' >/dev/null
  cat > "$ENV_FILE" <<ENV
ENGINE_RUN=$RUN_ADDRESS
ENGINE_MANAGE=$MANAGE_ADDRESS
ENGINE_KEY=$KEY
ENGINE_CONTAINER=$ENG
ENGINE_VOLUME=$VOL
ENGINE_NETWORK=$NET
ENGINE_IMAGE=$ENGINE
MODEL_ADDRESS=$MODEL_ADDRESS
ENV
  ready "$NAME" >/dev/null
  # The model the Engine and every profile made on it uses, written where scripts/ci-install-lib.sh writes it, after the
  # first start (the image writes its own config.yaml then), and the Engine restarted to read it.
  docker exec -i -u 10000 "$ENG" sh -ec 'cat > /opt/data/config.yaml' <<YAML
model:
  provider: custom
  default: fake-model
  base_url: http://fake-model:8080/v1
  api_key: fake-model-key
  context_length: 128000
# As scripts/engine-managed.yml holds it: a chat on the management socket runs in that process, never in the gateway.
dashboard:
  sessions: legacy
YAML
  docker restart "$ENG" >/dev/null
  ready "$NAME"
  # A stack that outlives this process (up, or run with KEEP=1) stays held by the shell that left it: recorded before
  # the cleanup trap is let go, so a failure to record it still removes the stack.
  if [ "$command" = up ] || [ "${KEEP:-0}" = 1 ]; then write_lock 1; fi
  trap - EXIT
}

# Both listeners answer 200 with the key, read from the stack's own network. A machine whose host route to a private
# bridge is not there (this one routes 10.231.x through its physical gateway) reaches the Engine's network address only
# from a container on that network, so the check runs one; the Engine binds its listeners there, as an install's does.
ready() {
  names "$1"
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  try_http() {
    # With the listeners published on loopback (a rootless daemon, no host route to the bridge) the check runs on
    # the host: a container on the bridge cannot reach the host's 127.0.0.1.
    if [ "${STACK_PUBLISH:-0}" = 1 ]; then
      node -e 'fetch(process.argv[1],{headers:process.argv[2]?{Authorization:"Bearer "+process.argv[2]}:{},signal:AbortSignal.timeout(15000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))' "$1" "${2:-}" > /dev/null 2>&1
    else
      docker run --rm --network "$NET" --entrypoint node "$NODE" -e \
        'fetch(process.argv[1],{headers:process.argv[2]?{Authorization:"Bearer "+process.argv[2]}:{},signal:AbortSignal.timeout(15000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))' \
        "$1" "${2:-}" > /dev/null 2>&1
    fi
  }
  tries=90
  while :; do
    run=000; manage=000
    try_http "$ENGINE_RUN/health" && run=200
    try_http "$ENGINE_MANAGE/api/profiles" "$ENGINE_KEY" && manage=200
    [ "$run" = 200 ] && [ "$manage" = 200 ] && break
    tries=$((tries - 1))
    [ "$tries" -gt 0 ] || { echo "the Engine did not answer: Run API $run, management $manage" >&2; docker logs "$ENG" 2>&1 | tail -40 >&2; exit 1; }
    sleep 2
  done
  digest=$(docker image inspect --format '{{index .RepoDigests 0}}' "$ENGINE")
  echo "engine image: ${ENGINE%@*} ($digest)"
  echo "run api: $ENGINE_RUN/health $run"
  echo "management: $ENGINE_MANAGE/api/profiles $manage"
  echo "env file: $ENV_FILE"
}

command=${1:-}
case "$command" in
  up) up "${2:?name}";;
  down) down "${2:?name}";;
  run)
    name=${2:?name}; shift 2
    trap 'exit 130' INT TERM
    up "$name"
    # KEEP=1 leaves the stack up for `exec` (a probe's seed is kept for the next try); stack.sh down removes it.
    if [ "${KEEP:-0}" = 1 ]; then trap - EXIT; else trap 'teardown "$name"' EXIT; fi
    names "$name"
    set -a; . "$ENV_FILE"; set +a
    "$@"
    ;;
  exec)
    # A command against a stack already up (KEEP=1 run, or up), which it leaves up.
    name=${2:?name}; shift 2
    names "$name"
    [ -f "$ENV_FILE" ] || { echo "no stack $name is up" >&2; exit 1; }
    set -a; . "$ENV_FILE"; set +a
    exec "$@"
    ;;
  check) exec sh "$HERE/check.sh";;
  *) sed -n '2,33p' "$0" >&2; exit 2;;
esac
