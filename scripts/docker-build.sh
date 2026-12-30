#!/usr/bin/env bash
# `docker build` with the machine's extra CA handed to the build (#562). A Claude Code cloud session's network re-signs
# every TLS connection with the session's own CA: the host's Node trusts it through NODE_EXTRA_CA_CERTS, and a build's
# `npm ci` and `next build` (the Google fonts) do not, so they fail with SELF_SIGNED_CERT_IN_CHAIN. When that variable
# names a file, it goes to the build as the BuildKit secret `build-ca`, which the Dockerfile's npm steps trust only while
# they run, through NODE_EXTRA_CA_CERTS and SSL_CERT_FILE: a secret is mounted for one step, never written to a layer
# or the build cache's key. The work sandbox image's pip step (sandbox/Dockerfile) trusts it the same way, through PIP_CERT
# (#5623).
# The same session reaches HTTPS hosts only through its own proxy on the host's 127.0.0.1 (HTTPS_PROXY), which a build's
# own network cannot reach, so `next build` could not fetch its fonts (#3629). When HTTPS_PROXY is set, the build runs on
# the host's network and is handed HTTPS_PROXY and NO_PROXY (both spellings, as tools read either). Docker keeps these
# proxy arguments out of the image's history and the cache key. An HTTP proxy is never handed over: the session's proxy
# answers a plain-HTTP request with 405, so apt's `http://deb.debian.org` would fail with exit 100, and that mirror is
# reached directly. Without either (CI, a release, a machine with no extra CA or proxy) this is the plain `docker build`
# it always was.
#   bash scripts/docker-build.sh -t gtmworks:ci .
set -euo pipefail
# The secret is a bundle: this host's own roots, then the extra CA (#3641). Node adds NODE_EXTRA_CA_CERTS to its roots,
# but `next build`'s Turbopack fetches the Google fonts in its own Rust code, which ignores that variable and trusts
# SSL_CERT_FILE alone instead of its roots: a lone extra CA there would be its only root.
ca=()
if [[ -n ${NODE_EXTRA_CA_CERTS:-} && -f $NODE_EXTRA_CA_CERTS ]]; then
  bundle=$(mktemp)
  trap 'rm -f "$bundle"' EXIT
  for roots in /etc/ssl/certs/ca-certificates.crt /etc/pki/tls/certs/ca-bundle.crt /etc/ssl/cert.pem; do
    if [[ -f $roots ]]; then cat "$roots" > "$bundle"; echo >> "$bundle"; break; fi
  done
  cat "$NODE_EXTRA_CA_CERTS" >> "$bundle"
  ca=(--secret "id=build-ca,src=$bundle")
fi
# Only a build by this host's own daemon is handed the proxy (#3638's review): the install lane's machine (DOCKER_HOST
# tcp://…) is a container of its own, whose host network has no proxy on its 127.0.0.1, so its builds stay as they were.
proxy=()
https_proxy=${HTTPS_PROXY:-${https_proxy:-}}
if [[ -n $https_proxy && ( -z ${DOCKER_HOST:-} || ${DOCKER_HOST} == unix://* ) ]]; then
  no_proxy=${NO_PROXY:-${no_proxy:-}}
  proxy=(--network host --build-arg "HTTPS_PROXY=$https_proxy" --build-arg "https_proxy=$https_proxy"
    --build-arg "NO_PROXY=$no_proxy" --build-arg "no_proxy=$no_proxy")
fi
# Not exec: the bundle goes once the build has read it.
docker build ${ca[@]+"${ca[@]}"} ${proxy[@]+"${proxy[@]}"} "$@"
