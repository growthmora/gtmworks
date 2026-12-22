file: `ci-integration.test.mjs`
promise: The real workflow's browser job: every shard with fail-fast off (six until #653, seven until #710, eight until #755)
promise, each passing `--shard=<i>/10`, loading the image and uploading its screenshots, report and server logs under its own shard, and no leg of a pull request's own (#2494)
promise; `./ci.sh integration --light`, which a session runs by hand, reads the change against the base, selects the specs through `scripts/browser-shards.mjs` and runs no proxy suite or image (#2364)
promise; the job installs no system package (no `apt`, no `--with-deps`)
promise, and its dependencies and browser come from the same cache entries the fast job keeps, the browser keyed by Playwright's version and the runner image and installed alone and saved before any test runs.
promise: The real `ci.sh` installs no system package for the CI integration run, and the navigation budgets keep their browser with its system packages, installed beside their stack (#359, #805).
promise: The chat's open time has a job of its own (#421): it runs `./ci.sh chat-open`, the `alone` project is empty where the shards run, and no shard runs `chat-steps.spec.ts`.
promise: A manual run with `delivery_shots` on, together with `repeat`, sets `DELIVERY_SHOTS=1` on the integration step and uploads `design/compare/`; with it off no capture test is defined (#4036).
promise: (#404, #421, #2364, #2494)
runtime: 0.1 s
also guarded by: —
decision: new (#404)
decision, extended (#421)
