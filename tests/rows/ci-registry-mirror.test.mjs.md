file: `ci-registry-mirror.test.mjs`
promise: Every builder CI sets up boots from Google's mirror of Docker Hub and reads Docker Hub's images through it, and the arm64 emulator's image comes from the mirror too, so a Docker Hub token outage does not fail `image` or `boot` (#2817).
runtime: 0.1 s
also guarded by: —
decision: new (#2817)
