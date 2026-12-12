file: `ci-registry-mirror.test.mjs`
promise: Every builder CI sets up boots from Google's mirror of Docker Hub, its image pinned by digest, and reads Docker Hub's images through the mirror, and the arm64 emulator's image comes from the mirror pinned by digest too, so `image` and `boot` do not wait on Docker Hub's token server while the mirror serves those images; a base the mirror cannot serve still falls back to Docker Hub, and the two setup images have no fallback (#2817).
promise: The release's builders and arm64 emulator (`.github/workflows/release.yml`) are held to the same: a release started while Docker Hub's token server is down reads those images from the mirror (#2822).
runtime: 0.1 s
also guarded by: —
decision: new (#2817)
decision, extended (#2822)
