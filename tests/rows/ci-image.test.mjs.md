file: `ci-image.test.mjs`
promise: The image boot proof `scripts/ci-image.sh` waits, up to a deadline (`CI_IMAGE_WORKER_SECONDS`, 90 s), for the line the worker logs after its first error-free pass, never a fixed wait: a worker that never polls fails at the deadline naming it, one that logs the line passes at once, and a worker error or a stopped worker still fails (#2807).
runtime: 3 s
also guarded by: —
decision: new (#2807)
