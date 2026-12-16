file: `ci-runners.test.mjs`
promise: Every job runs on `ubuntu-latest`; no ledger, CI health, lane-proof or PC-routing job or script is left (#334)
promise; the release workflows stay on `ubuntu-latest`; a PR reads no secret.
promise: Every lane's port lies below the kernel's range for outgoing connections, and no job reserves ports (#1621, replacing #225's reservation)
promise; `scripts/ci-runner.mjs holders` names what holds a port in the stack's range, and `scripts/local-db.sh` prints it when a stack does not start.
promise: The proxy suite's Caddy serves on `proxyPort` (tests/lane.mjs), a port of the stacks' range no lane binds, on loopback, never 443, and `scripts/proxy-stack.sh` prints the holders when it does not start; the public origin keeps no port, reached through `scripts/proxy-tunnel.mjs`, which carries only `CONNECT app.gtmworks.test:443` (#2921).
promise; the stack reports ready only on the tunnel's own ready line and does not start when another process holds the tunnel's port, both ports come from the config, and the tunnel test's wait fails with the child's stderr instead of hanging (#2939).
promise; the stack's Caddy is pulled and run with an empty Docker client config (no Docker Hub login), pinned by version and digest and pulled from `mirror.gcr.io` first, and run from Docker Hub by the same digest when the mirror cannot answer, so the runner's refused Docker Hub login no longer fails a whole integration shard (#3565).
runtime: 0.3 s
also guarded by: —
decision: keep
decision; its PC cases (moved port block, lane count, cleanup) removed with the PC routing (#334)
decision, extended (#2921)
decision, extended (#2939)
decision, extended (#3565)
