file: `backup-store-moment.test.mjs`
promise: A backup in the store is the moment the install was held (#5818): what changed, came or went between the live part and the hold (the database, a stored file, an Engine's SQLite, a work folder) comes back as at the hold, modes, owners and both names of a file included, on an empty install from the address, the keys and the password; a second backup reads no unchanged file and sends under a twentieth; no key or password is in a log, an argument or `docker inspect`; the server keeps no file larger than what changed and is asked for no more room; and a store cut off at the hold holds nothing longer.
runtime: 110 s
also guarded by: install job (`backup-store`)
decision: new (#5818)
