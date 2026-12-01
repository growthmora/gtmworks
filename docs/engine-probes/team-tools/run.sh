#!/bin/sh
# The team-tools probes of #1129 (spec #1124): prints the answers of docs/engine-probes/connections-tool.md,
# copied-app.md, plugin-approval.md and profile-delete.md again on a throwaway Engine of the pinned image, then removes
# everything it made. About twelve minutes, most of it waiting on the gateway's housekeeping tick.
#
#   sh docs/engine-probes/team-tools/run.sh              all four parts, in order
#   sh docs/engine-probes/team-tools/run.sh approval     one part: connections, copy, approval or delete
#   PROBE_KEEP=1 sh docs/engine-probes/team-tools/run.sh  leave the stack up afterwards (stack.sh down team-tools)
#
# The Engine runs with the install's managed configuration (scripts/engine-managed.yml) changed as spec #1124 would change
# it (Hermes's own `connections` toolset leaves the tools no Agent gets and joins the tools every Agent gets), and with the
# probes' own plugin (team-tools/plugin) enabled and offered beside gtmworks's, which is mounted as an install mounts it.
# A stand-in vendor (vendor.mjs) runs on the Engine's network, which has no route out. No Work sandbox is started: no
# turn of the probe runs a terminal command. The probe itself runs on this machine and reaches the Engine's network
# address, as the other probes do; on a rootless Docker run it as STACK_PUBLISH=1 STACK_INTERNAL=0 (the vendor is then
# reached through the Engine's network only, and the part that needs it from here says so).
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=team-tools
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
# The install's managed file, with `connections` on for every Agent and the probes' plugin enabled beside gtmworks's.
sed -e 's/kanban, delegation, gtmworks\]/kanban, delegation, gtmworks, connections, gtmprobe]/' \
    -e 's/, onboarding, connections\]/, onboarding]/' \
    -e 's/^  enabled: \[gtmworks\]$/  enabled: [gtmworks, gtmprobe]/' \
    "$REPO/scripts/engine-managed.yml" > "$MANAGED"
[ "$(grep -c 'gtmworks, connections, gtmprobe\]' "$MANAGED")" = 2 ] && grep -q ', onboarding\]$' "$MANAGED" \
  && grep -q '^  enabled: \[gtmworks, gtmprobe\]$' "$MANAGED" \
  || { echo "scripts/engine-managed.yml changed shape: the probe could not turn connections on" >&2; exit 1; }
chmod 644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$HERE/plugin:/opt/hermes/plugins/gtmprobe:ro
$HERE:/opt/probe:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
KEEP=1 sh "$REPO/docs/engine-probes/engine-stack/stack.sh" up "$NAME"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
if [ "${PROBE_KEEP:-0}" = 1 ]; then trap 'rm -f "$MANAGED"' EXIT INT TERM
else trap 'sh "$REPO/docs/engine-probes/engine-stack/stack.sh" down "$NAME"; rm -f "$MANAGED"' EXIT INT TERM; fi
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
