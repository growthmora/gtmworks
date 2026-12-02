#!/bin/sh
# What an installed server and the one-line install read, asked of one owner's path, with no token (#1216).
#   sh probe.sh <owner> [repo]
# Each line: what was asked, the first answer (with the address it redirects to) and the final one after following
# redirects, as `curl -L` (scripts/get.sh) and fetch (lib/updates.mjs) follow them. No token is sent, as an installed
# server sends none. GitHub allows 60 such API reads an hour from one address: run it from a machine that has no
# installed gtmworks, or its update check shares that budget.
set -u
owner=$1 repo=${2:-move-drill-1216}
body=$(mktemp)
ask() { # name url
  first=$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$2" 2>&1)
  final=$(curl -sS -o "$body" -w '%{http_code} %{url_effective}' -L --max-redirs 5 "$2" 2>&1)
  printf '%-16s first: %.90s\n%-16s final: %.90s\n' "$1" "$first" '' "$final"
}
ask raw-main     "https://raw.githubusercontent.com/$owner/$repo/main/scripts/get.sh"
ask raw-tag      "https://raw.githubusercontent.com/$owner/$repo/v0.0.1/scripts/get.sh"
ask releases-api "https://api.github.com/repos/$owner/$repo/releases?per_page=100&page=1"
printf '%-16s %s\n' tags "$(tr -d '\n' < "$body" | grep -o '"tag_name": *"[^"]*"' | tr '\n' ' ')"
ask asset        "https://github.com/$owner/$repo/releases/download/v0.0.1/install.sh"
ask api-tarball  "https://api.github.com/repos/$owner/$repo/tarball/v0.0.1"
ask codeload     "https://codeload.github.com/$owner/$repo/tar.gz/v0.0.1"
ask web          "https://github.com/$owner/$repo"
# The registry, read as lib/updates.mjs reads it: an anonymous pull token, then the manifest of a tag.
for tag in before main after; do
  token=$(curl -sS "https://ghcr.io/token?scope=repository:$owner/$repo:pull&service=ghcr.io" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
  status=$(curl -sS -o "$body" -w '%{http_code}' -H "Authorization: Bearer $token" \
    -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json' \
    "https://ghcr.io/v2/$owner/$repo/manifests/$tag")
  printf '%-16s %s %.80s\n' "ghcr :$tag" "$status" "$(tr -d '\n ' < "$body")"
done
rm -f "$body"
