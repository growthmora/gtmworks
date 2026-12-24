file: `install-restore.test.mjs`
promise: What a backup and a restore hold, stop, refuse and leave behind (`install.test.mjs` says each promise; split from it by #4492)
runtime: 25 s
also guarded by: install job (`backup`, `previous-archive`)
decision: keep (split from `install.test.mjs`, #4492)
