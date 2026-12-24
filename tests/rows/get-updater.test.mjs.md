file: `get-updater.test.mjs`
promise: The updater's own runs: put in cron or a systemd user timer, an Owner's request, an Add-on's request and the install lock (`get.test.mjs` says each promise; split from it by #4492, so the installer's command tests run side by side)
runtime: 45 s
also guarded by: install job
decision: keep (split from `get.test.mjs`, #4492)
