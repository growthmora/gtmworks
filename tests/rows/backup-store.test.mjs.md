file: `backup-store.test.mjs`
promise: The backup store (#5818): over a made-up year the store keeps 7 daily, 4 weekly and 3 monthly backups and nothing of a failed run, and never another server's; a bucket is tried before anything is saved, its password shown once; and a wrong key, a wrong password, an address that does not answer, a folder that is not there and a full store each say so in their own words, with the last good backup still there and named. Runs scripts/install.sh with real restic in Docker, over a bucket of its own (`s3-store.mjs`).
runtime: 85 s
also guarded by: install job (`backup-store`)
decision: new (#5818)
