# The Plan board Add-on's image (ADR 0045, #1366): its own program, with Node and its database client alone (#1367), run
# as its own container on the install's network with no published port. Built from this folder alone.
FROM node:22-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee
WORKDIR /addon
# PLAN_BOARD_PLACE: where this container keeps whether it stands by with its timers (timers.mjs, #4495).
ENV NODE_ENV=production PORT=8080 PLAN_BOARD_PLACE=/place/plan-board
RUN mkdir /place && chown node:node /place
COPY --chown=node:node package.json package-lock.json ./
# The npm step trusts the build machine's extra CA, when scripts/docker-build.sh hands one over as the secret build-ca
# (a cloud session's network, #562), for that step only: no layer keeps it, and a build without it sets nothing.
RUN --mount=type=secret,id=build-ca if [ -f /run/secrets/build-ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build-ca SSL_CERT_FILE=/run/secrets/build-ca; fi; npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --chown=node:node *.mjs ./
COPY --chown=node:node store ./store
COPY --chown=node:node routes ./routes
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node messages ./messages
COPY --chown=node:node public ./public
# Which build this image is (#3410): empty for a versioned image (plan-board-vX.Y.Z) or a source install's build; for a
# main build, main and the commit's short SHA, which the install prints after the version (scripts/install.sh addon_up).
# Last, so the layers above stay cached from one commit to the next.
ARG PLAN_BOARD_BUILD=
ENV PLAN_BOARD_BUILD=$PLAN_BOARD_BUILD
USER node
EXPOSE 8080
# Fast while starting, then every 30 s once healthy (#4067); retries keep the 5 min to unhealthy.
HEALTHCHECK --interval=30s --start-interval=5s --start-period=120s --timeout=5s --retries=10 CMD ["node", "-e", "require('net').connect(8080,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"]
CMD ["node", "server.mjs"]
