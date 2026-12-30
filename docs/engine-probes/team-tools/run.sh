#!/bin/sh
# The team-tools probes of #1129 (spec #1124): prints the answers of docs/engine-probes/connections-tool.md,
# copied-app.md, plugin-approval.md and profile-delete.md again on a throwaway Engine of the pinned image, then removes
# everything it made. About twelve minutes, most of it waiting on the gateway's housekeeping tick.
#
#   sh docs/engine-probes/team-tools/run.sh              every part, in order
#   sh docs/engine-probes/team-tools/run.sh approval     one part: connections, copy, approval, asked or delete
#   PROBE_KEEP=1 sh docs/engine-probes/team-tools/run.sh  leave the stack up afterwards (stack.sh down team-tools)
#
# The Engine runs with the install's managed configuration (scripts/engine-managed.yml), and with the probes' own plugin
# (team-tools/plugin) enabled and offered beside gtmworks's, which is mounted as the template mounts it.
# A stand-in vendor (vendor.mjs) runs on the Engine's network, which has no route out. No Work sandbox is started: the
# one script a turn runs (`asked`) runs in the Engine's own throwaway container. The probe itself runs on this machine and reaches the Engine's network
# address, as the other probes do; on a rootless Docker run it as STACK_PUBLISH=1 STACK_INTERNAL=0 (the vendor is then
# reached through the Engine's network only, and the part that needs it from here says so).
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=team-tools
MANAGED=$(mktemp)
SSH=$(mktemp)
trap 'rm -f "$MANAGED" "$SSH"' EXIT
# In the place of the Engine's ssh, for the one turn that runs a script (#5027): each command it is asked to run, in the
# Engine's own container, which is thrown away.
cat > "$SSH" <<'SH'
#!/bin/sh
all=" $* "
while [ $# -gt 0 ]; do case "$1" in *@*) shift; break;; esac; shift; done
case "$all" in *' -O '*|*' -N '*) exit 0;; esac
mkdir -p /tmp/sandbox && cd /tmp/sandbox
exec bash -c "$*"
SH
chmod 755 "$SSH"
# The install's managed file, which offers `connections` to every Agent, with the probes' plugin enabled and offered beside
# gtmworks's.
sed -e 's/kanban, delegation, connections, gtmworks\]/kanban, delegation, connections, gtmworks, gtmprobe]/' \
    -e 's/^  disabled: \[\]$/  disabled: []\n  enabled: [gtmworks, gtmprobe]/' \
    "$REPO/scripts/engine-managed.yml" > "$MANAGED"
[ "$(grep -c 'connections, gtmworks, gtmprobe\]' "$MANAGED")" -ge 2 ] && [ "$(grep -c 'connections, gtmworks\]' "$MANAGED")" = 0 ] \
  && grep -q '^  enabled: \[gtmworks, gtmprobe\]$' "$MANAGED" \
  || { echo "scripts/engine-managed.yml changed shape: the probe could not enable its plugin" >&2; exit 1; }
chmod 644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$HERE/plugin:/opt/hermes/plugins/gtmprobe:ro
$SSH:/usr/local/bin/ssh:ro
$HERE:/opt/probe:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
KEEP=1 sh "$REPO/docs/engine-probes/engine-stack/stack.sh" up "$NAME"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
if [ "${PROBE_KEEP:-0}" = 1 ]; then trap - EXIT; trap - INT TERM # the Engine's mounts stay for a restart
else trap 'sh "$REPO/docs/engine-probes/engine-stack/stack.sh" down "$NAME"; rm -f "$MANAGED" "$SSH"' EXIT INT TERM; fi
set -a; . "$STATE/$NAME.env"; set +a
# The vendor, on the Engine's network at .30 of its subnet; it names itself by that address, so the Engine and this
# machine reach the same URLs.
SUBNET=$(docker network inspect -f '{{(index .IPAM.Config 0).Subnet}}' "$ENGINE_NETWORK" | sed 's/\.0\/24$//')
VENDOR_ADDRESS=http://$SUBNET.30:9123
# The vendor's access tokens live ACCESS_TTL seconds; probe.mjs waits on the same value.
export ACCESS_TTL=${ACCESS_TTL:-20}
docker run -d --name "probe-$NAME-vendor" --network "$ENGINE_NETWORK" --ip "$SUBNET.30" -e VENDOR_PUBLIC="$VENDOR_ADDRESS" -e ACCESS_TTL \
  -v "$HERE/vendor.mjs:/vendor.mjs:ro" node:22.14.0-alpine3.21 node /vendor.mjs >/dev/null
export VENDOR_ADDRESS
echo "VENDOR_ADDRESS=$VENDOR_ADDRESS" >> "$STATE/$NAME.env"
cd "$REPO"
node "$HERE/probe.mjs" "$@"
