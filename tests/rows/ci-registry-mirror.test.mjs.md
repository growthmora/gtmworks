file: `ci-registry-mirror.test.mjs`
promise: Every builder CI sets up boots from Google's mirror of Docker Hub, its image pinned by digest, and reads Docker Hub's images through the mirror, and the arm64 emulator's image comes from the mirror pinned by digest too, so `image` and `boot` do not wait on Docker Hub's token server while the mirror serves those images; a base the mirror cannot serve still falls back to Docker Hub, and the two setup images have no fallback (#2817).
promise: The release's builders and arm64 emulator (`.github/workflows/release.yml`) are held to the same: a release started while Docker Hub's token server is down reads those images from the mirror (#2822).
promise: `ci.yml`, `design-compare.yml` and `disorder.yml` read Docker Hub with no account: each sets `DOCKER_CONFIG` once for every job to a directory of its own under `/tmp`, which no job or step sets back and no `docker/login-action` signs in to, so the runner image's own Docker Hub sign-in (`githubactions`), which Docker Hub refused on 2026-12-16 and failed every install area through the mirror too, is never sent (#3573).
runtime: 0.1 s
also guarded by: —
decision: new (#2817)
decision, extended (#2822)
decision, extended (#3573)
