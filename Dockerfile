FROM node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
# The npm steps trust the build machine's extra CA, when scripts/docker-build.sh hands one over as the secret build-ca
# (a cloud session's network, #562), for that step only: no layer keeps it, and a build without it sets nothing.
RUN --mount=type=secret,id=build-ca if [ -f /run/secrets/build-ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build-ca SSL_CERT_FILE=/run/secrets/build-ca; fi; npm ci

FROM node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS production-dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=build-ca if [ -f /run/secrets/build-ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build-ca SSL_CERT_FILE=/run/secrets/build-ca; fi; npm ci --omit=dev

FROM dependencies AS build
# The CI image build passes NEXT_SKIP_CHECKS=true: the fast job already linted and type-checked this change, so `npm run
# build` does neither (#403, scripts/build.sh). Its default keeps both in a release image or a local build.
ARG NEXT_SKIP_CHECKS=false
COPY . .
RUN --mount=type=secret,id=build-ca if [ -f /run/secrets/build-ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build-ca SSL_CERT_FILE=/run/secrets/build-ca; fi; npm run build

FROM node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS runner
WORKDIR /app
# The version this image is (#442): the release workflow passes X.Y.Z for a release and main for a main build, and the app
# compares it with the newest on that channel (lib/updates.mjs). A local or CI build has none and checks nothing.
ARG GTMWORKS_VERSION=
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 GTMWORKS_VERSION=$GTMWORKS_VERSION
# Where this container keeps what its web process is while two versions run (lib/web-place.mjs, #4495).
ENV GTMWORKS_WEB_PLACE=/place/web
RUN mkdir /place && chown node:node /place
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next/static ./.next/static
# The providers' and apps' logos with their licences (#424): a standalone build does not carry public/.
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/worker ./worker
COPY --from=build --chown=node:node /app/lib ./lib
# The Plan board Add-on's gate (lib/plan-board-gate.mjs, #1366) reads the contract the Add-on holds it to and its hash (#3429), and the email
# gate reads a message's files and subject with the Add-on's own reader (#1834).
COPY --from=build --chown=node:node /app/addons/plan-board/contract.mjs /app/addons/plan-board/contract-hash.mjs /app/addons/plan-board/mail-in.mjs ./addons/plan-board/
# The browsers that show a person's notifications (#4439, lib/push-devices.mjs, lib/company-alert-push.mjs): the push the
# gate and the worker sign with, and the service worker the gate serves, with or without the Add-on.
COPY --from=build --chown=node:node /app/addons/plan-board/push.mjs ./addons/plan-board/
COPY --from=build --chown=node:node /app/addons/plan-board/public/sw.js ./addons/plan-board/public/
# The words of an alert on a phone (lib/company-alert-push.mjs) hold an Arabic name apart as the Add-on's do, and an Agent's
# card and comment have the Add-on's own limits (lib/plan-board-agent.mjs), with what that file imports. A file lib/, the
# worker or a script here imports from outside them is copied by name: tests/image-imports.test.mjs fails on one left out.
COPY --from=build --chown=node:node /app/addons/plan-board/public/page/note-words.js /app/addons/plan-board/public/page/note-path.js ./addons/plan-board/public/page/
COPY --from=build --chown=node:node /app/addons/plan-board/routes/requests.mjs ./addons/plan-board/routes/
COPY --from=build --chown=node:node /app/addons/plan-board/comments.mjs /app/addons/plan-board/refused.mjs ./addons/plan-board/
COPY --from=build --chown=node:node /app/addons/plan-board/public/markdown.js ./addons/plan-board/public/
# The words a person meant by a name typed with the keyboard on the other language, which the app's own lists ask too (#5334).
COPY --from=build --chown=node:node /app/addons/plan-board/public/meant.mjs /app/addons/plan-board/public/folded.mjs ./addons/plan-board/public/
# The installer registers the install's Engine record through this script (#380); a release image needs it too.
COPY --from=build --chown=node:node /app/scripts/install-engine.mjs /app/scripts/company-add.mjs /app/scripts/company-list.mjs /app/scripts/company-password-link.mjs /app/scripts/install-owner.mjs ./scripts/
# The updater asks every Engine's GET /health/detailed through this script (#2119): the web image serves it too.
COPY --from=build --chown=node:node /app/scripts/engines-busy.mjs ./scripts/
# gtmworks's own web server (ADR 0060): Next's standalone build, and the Screen's live stream on the same address.
COPY --from=build --chown=node:node /app/scripts/web-server.mjs /app/scripts/web-requests.mjs ./scripts/
COPY --from=build --chown=node:node /app/scripts/update-artifacts.mjs /app/scripts/update-decision.mjs /app/scripts/update-warmup.mjs /app/scripts/update-warmup-probe.mjs /app/scripts/pages-switch.mjs ./scripts/
COPY --from=build --chown=node:node /app/package.json ./package.json
# Settings › About opens both as plain text (/licenses/<name>, #616).
COPY --from=build --chown=node:node /app/LICENSE /app/THIRD_PARTY_NOTICES.md ./
COPY --from=build --chown=node:node /app/components/paperclip/fonts/*.txt /app/components/paperclip/fonts/NOTICE.md ./licenses/paperclip/fonts/
# Everything an install reads from a source checkout, so a release install needs only its compose file and install
# script: in release mode scripts/install.sh copies /app/install into the install directory (#49).
COPY --from=build --chown=node:node /app/lib ./install/lib
COPY --from=build --chown=node:node /app/scripts/install-db.sql /app/scripts/local-default-privileges.sql /app/scripts/install-key.sh /app/scripts/install-nginx.conf /app/scripts/install-gateway-real-ip.sh /app/scripts/engine-template.yml /app/scripts/engine-managed.yml /app/scripts/engine-managed.env /app/scripts/engine-listener-address.py /app/scripts/engine-listener-address.sh /app/scripts/engine-after-stop.sh /app/scripts/engine-codex-accounts.sh /app/scripts/engine-pool-order.sh /app/scripts/engine-profile-configs.sh /app/scripts/engine-dashboard-theme.yaml /app/scripts/engine-dashboard-theme.sh /app/scripts/engine-ssh.sh ./install/scripts/
COPY --from=build --chown=node:node /app/scripts/pages-switch.sh ./install/scripts/
COPY --from=build --chown=node:node /app/supabase/migrations ./install/supabase/migrations
# The main channel (scripts/get.sh --channel main) has no GitHub Release: its compose file and install script are written
# from these source files by release-assets.mjs, run inside the main image for the digest the install just pulled. Every
# image also carries its own get.sh, the gtmworks command an install or update of it leaves behind (#437).
COPY --from=build --chown=node:node /app/docker-compose.install.yml ./release-source/
COPY --from=build --chown=node:node /app/scripts/install.sh /app/scripts/get.sh /app/scripts/release-assets.mjs /app/scripts/engine-template.yml /app/scripts/engine-managed.yml /app/scripts/engine-managed.env /app/scripts/engine-listener-address.py /app/scripts/engine-listener-address.sh /app/scripts/engine-after-stop.sh /app/scripts/engine-codex-accounts.sh /app/scripts/engine-pool-order.sh /app/scripts/engine-profile-configs.sh /app/scripts/engine-dashboard-theme.yaml /app/scripts/engine-dashboard-theme.sh /app/scripts/engine-ssh.sh ./release-source/scripts/
# The work sandbox image of the same commit's source (#392, #4490, ADR 0059), by tag and digest: the release workflow
# builds it first, or finds the one already published for that source, and passes it here, so release-assets.mjs pins the
# sandbox the image was released with. A local or CI build has none.
ARG GTMWORKS_SANDBOX_IMAGE=
RUN if [ -n "$GTMWORKS_SANDBOX_IMAGE" ]; then printf '%s\n' "$GTMWORKS_SANDBOX_IMAGE" > ./release-source/sandbox-image; fi
# The Plan board Add-on's image this release pins (#1546), by tag and digest: a tagged release's is the version of
# lib/addons.mjs its plan-board-vX.Y.Z tag published, a main build's the one it built from its own commit (#3410). The
# release workflow checks it and passes it here, so a main build's install files pin it.
ARG GTMWORKS_PLAN_BOARD_IMAGE=
RUN if [ -n "$GTMWORKS_PLAN_BOARD_IMAGE" ]; then printf '%s\n' "$GTMWORKS_PLAN_BOARD_IMAGE" > ./release-source/plan-board-image; fi
# The revisions of gtmworks's plugin this release's app is proven to work with (#4491), its own first, one to a line: an
# install whose Engines run another gets its pages only with its Agents. The release workflow proves them and passes them
# here (scripts/plugin-before.mjs). A local or CI build names none.
ARG GTMWORKS_PLUGIN_REVISIONS=
RUN if [ -n "$GTMWORKS_PLUGIN_REVISIONS" ]; then printf '%s\n' $GTMWORKS_PLUGIN_REVISIONS > ./release-source/plugin-revisions; fi
USER node
EXPOSE 3000
CMD ["node", "scripts/web-server.mjs"]
