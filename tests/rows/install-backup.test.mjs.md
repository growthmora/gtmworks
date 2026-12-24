file: `install-backup.test.mjs`
promise: A backup and its restore bring back every Engine's volume and key, archives of earlier installs too (`install.test.mjs` says each promise; split from it by #4492, so the installer's tests run side by side)
runtime: 28 s
also guarded by: install job (`backup`, `backup-engines`)
decision: keep (split from `install.test.mjs`, #4492)
