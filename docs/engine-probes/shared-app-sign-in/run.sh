#!/bin/sh
# The probe of #4449: one sign-in of an App shared by several Agents' profiles, on a throwaway Engine of the pinned image
# with gtmworks's plugin mounted as an install mounts it, against a vendor that rotates its refresh token. It prints the
# answers of docs/engine-probes/shared-app-sign-in.md, exits non-zero when one is not as recorded, and removes everything it
# made. About three minutes, most of it waiting for access tokens to end.
#
#   sh docs/engine-probes/shared-app-sign-in/run.sh
#   sh docs/engine-probes/shared-app-sign-in/run.sh idle           the probe of #4551 instead (idle.mjs): Apps left idle
#   sh docs/engine-probes/shared-app-sign-in/run.sh loopback       the probe of #4621 (loopback.mjs): no public way back
#   PROBE_KEEP=1 sh docs/engine-probes/shared-app-sign-in/run.sh   leave the stack up (stack.sh down shared-sign-in)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
PROBE=${1:-probe}
NAME=shared-sign-in
[ "$PROBE" = probe ] || NAME=$NAME-$PROBE
STACK="$REPO/docs/engine-probes/engine-stack/stack.sh"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
KEEP=1 sh "$STACK" up "$NAME"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
[ "${PROBE_KEEP:-0}" = 1 ] || trap 'sh "$STACK" down "$NAME"' EXIT INT TERM
set -a; . "$STATE/$NAME.env"; set +a
# The team-tools probes' vendor, on the Engine's network at .30 of its subnet: `/rot/mcp` hands out a new refresh token at
# each renewal and refuses the one used.
SUBNET=$(docker network inspect -f '{{(index .IPAM.Config 0).Subnet}}' "$ENGINE_NETWORK" | sed 's/\.0\/24$//')
export VENDOR_ADDRESS=http://$SUBNET.30:9123 ACCESS_TTL=${ACCESS_TTL:-8}
docker run -d --name "probe-$NAME-vendor" --network "$ENGINE_NETWORK" --ip "$SUBNET.30" -e VENDOR_PUBLIC="$VENDOR_ADDRESS" -e ACCESS_TTL \
  -v "$REPO/docs/engine-probes/team-tools/vendor.mjs:/vendor.mjs:ro" node:22.14.0-alpine3.21 node /vendor.mjs >/dev/null
cd "$REPO"
node "$HERE/$PROBE.mjs"
