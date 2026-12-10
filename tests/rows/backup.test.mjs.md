file: `backup.test.mjs`
promise: The Backup section's list of included paths is exactly what `scripts/install.sh backup` archives, each item has both catalogues' strings, and no API route backs up or restores.
promise: Every Company's work folder is one of those items (#399).
promise: An archived Conversation stays archived through a backup and a restore (spec #667): the backup area archives one in every Company and finds it archived after the restore (scripts/ci-install-check.sh)
promise, and a Conversation's Engine session flag is in the Engine's data, also in the archive; no Channel or old-board Card is made or checked (spec #921, #1296).
promise: (#33)
runtime: 0.1 s
also guarded by: none
decision: new
