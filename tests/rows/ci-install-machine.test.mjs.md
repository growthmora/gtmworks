file: `ci-install-machine.test.mjs`
promise: The install machine (#608)
promise, through `scripts/ci-install-machine.sh`: `images` lists every image the install proof pulls — the install's pinned images (Postgres, the Engine, the proxy)
promise, the checks' helpers, the other registries' (Playwright) and the fixed older releases' images such as the mailbox their installs start (#956) — each once and sorted, never a `gtmworks` image or a variable, the list `./ci.sh install` loads from the host; every Docker Hub image it lists is pinned by digest, the checks' helpers named once each in `scripts/ci-install-lib.sh` and run by those names only, the installer's own `alpine` and `node` tags aside (#3164, filed as #3186); with a stand-in `docker`, `start` first removes a machine a reused runner kept, starts `install-docker` from `mirror.gcr.io`'s `docker:28.5.1-dind` pinned by digest, or Docker Hub's by the same digest when the mirror cannot answer (#3164), on 127.0.0.1:2375 and waits for it, and `stop` removes it and is no failure when there is none.
runtime: 0.2 s
also guarded by: —
decision: new (#608)
decision, extended (#3164)
