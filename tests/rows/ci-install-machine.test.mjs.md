file: `ci-install-machine.test.mjs`
promise: The install machine (#608)
promise, through `scripts/ci-install-machine.sh`: `images` lists every image the install proof pulls — the install's pinned images (Postgres, the Engine, the proxy)
promise, the checks' helpers, the other registries' (Playwright) and the fixed older releases' images such as the mailbox their installs start (#956) — each once and sorted, never a `gtmworks` image or a variable, the list `./ci.sh install` loads from the host; with a stand-in `docker`, `start` first removes a machine a reused runner kept, starts `install-docker` (`docker:28.5.1-dind`) on 127.0.0.1:2375 and waits for it, and `stop` removes it and is no failure when there is none.
promise: `start` starts the machine reading Docker Hub through Google's mirror (`--registry-mirror=https://mirror.gcr.io`), as CI's builders do, so a Docker Hub 502 while the mirror serves the image no longer fails an install area such as `install-sandbox-rollback`; the daemon still falls back to Docker Hub (#3159).
promise: Every Docker Hub image `images` lists is pinned by digest: the checks' helpers are named once each in `scripts/ci-install-lib.sh` and run by those names only; `start` pulls `install-docker`'s `docker:28.5.1-dind` from `mirror.gcr.io`, pinned by digest, and runs Docker Hub's by the same digest when the mirror cannot answer (#3164).
promise: The installer's and the gtmworks command's own helpers that `images` lists are pinned by digest like every other, so a bare tag of theirs fails the digest test; #3164's line no longer sets their tags aside, since #3186 pinned them (#3195).
promise: `pull` fetches every Docker Hub image `images` lists onto the machine before the area starts (the install machine action's second step), all at once, each tried again after longer and longer waits that add up to minutes, and fails by the image's name once none of its tries got it, so a registry that refuses for a minute fails no install area, as Docker Hub's refusals failed every one on run 49889974857; the machine's daemon runs with `--debug` and a pull that fails prints the machine's own registry lines for that image, and the proxy area's `caddy:2` is pinned by digest in `scripts/ci-install-lib.sh` like the other helpers, so `images` lists it and it is pulled too (#3566).
runtime: 0.2 s
also guarded by: —
decision: new (#608)
decision, extended (#3159)
decision, extended (#3164)
decision, extended (#3186)
decision, extended (#3195)
decision, extended (#3566)
