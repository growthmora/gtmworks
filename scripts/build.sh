#!/usr/bin/env bash
# `npm run build`. Next 15's `next build` linted the app's own folders before building and Next 16's does not, so the
# gate stays here: a release image and a local build lint what Next 15 linted (app, components, lib and the request
# proxy, `proxy.ts`), then build. The CI image build sets NEXT_SKIP_CHECKS=true, as the fast job already linted this change (#403, #2886).
set -euo pipefail
cd "$(dirname "$0")/.."
# The build's own identity (#3525, lib/build-identity.mjs): one for this build and every worker it starts, fresh unless
# the caller names one.
export NEXT_DEPLOYMENT_ID=${NEXT_DEPLOYMENT_ID:-$(node lib/build-identity.mjs fresh)}
if [[ ${NEXT_SKIP_CHECKS:-} != true ]]; then npx --no-install eslint app components device lib proxy.ts; fi
npx --no-install next build
# The Device app's files (#5783), which go out with the app's own static files, after Next has made that folder afresh.
npx --no-install vite build --config device/vite.config.mts --logLevel warn
# Its scripts and stylesheets, packed once here instead of for every browser that asks (#4510).
exec node scripts/pack-files.mjs
