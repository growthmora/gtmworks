file: `ci-runners.test.mjs`
promise: Every job runs on `ubuntu-latest`; no ledger, CI health, lane-proof or PC-routing job or script is left (#334)
promise; the release workflows stay on `ubuntu-latest`; a PR reads no secret.
promise: Every lane's port lies below the kernel's range for outgoing connections, and no job reserves ports (#1621, replacing #225's reservation)
promise; `scripts/ci-runner.mjs holders` names what holds a port in the stack's range, and `scripts/local-db.sh` prints it when a stack does not start.
runtime: 0.2 s
also guarded by: —
decision: keep
decision; its PC cases (moved port block, lane count, cleanup) removed with the PC routing (#334)
