file: `backup-store-in-place.test.mjs`
promise: A backup in the store put back over the data that is there (#5819): the database, an Engine's data, a stored file and a work folder are as at the backup, what came since is gone, and little of the bucket is read; and a store cut off in the middle leaves the install stopped with what to run, and the same run goes on from there. Runs scripts/install.sh with real restic in Docker, over a bucket of its own.
runtime: 80 s
also guarded by: install job (`updater`)
decision: new (#5819)
