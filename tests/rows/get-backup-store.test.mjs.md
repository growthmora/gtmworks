file: `get-backup-store.test.mjs`
promise: The host command over a backup store (#5818): `gtmworks backup-store`, `backups` and `restore <name>`, the nightly backup into the store with no archive left here, a failed one naming the last good one there, and the downloaded archive gone once the restore is over and kept while it is unfinished.
runtime: 3 s
also guarded by: —
decision: new (#5818)
