file: `ci-install-machine.test.mjs`
promise: The install machine (#608)
promise, through `scripts/ci-install-machine.sh`: `images` lists every image the install proof pulls — the install's pinned images (Postgres, the Engine, the proxy)
promise, the checks' helpers, the other registries' (Playwright) and the fixed older releases' images such as the mailbox their installs start (#956) — each once and sorted, never a `gtmworks` image or a variable, the list `./ci.sh install` loads from the host; with a stand-in `docker`, `start` first removes a machine a reused runner kept, starts `install-docker` (`docker:28.5.1-dind`) on 127.0.0.1:2375, reading Docker Hub through Google's mirror (`--registry-mirror=https://mirror.gcr.io`, #3159: Docker Hub's 502 failed `install-sandbox-rollback`), and waits for it, and `stop` removes it and is no failure when there is none.
runtime: 0.2 s
also guarded by: —
decision: new (#608)
decision, extended (#3159)
