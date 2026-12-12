file: `ci-image.test.mjs`
promise: The image boot proof `scripts/ci-image.sh` waits, up to a deadline (`CI_IMAGE_WORKER_SECONDS`, 90 s), for the line the worker logs after the Agent replies loop's first error-free pass, never a fixed wait: a worker that never polls, or whose only finished pass is another loop's, fails at the deadline naming it, one that logs the line passes at once, and an Agent replies error or a stopped worker fails at once (#2807).
runtime: 3 s
also guarded by: —
decision: new (#2807)
