file: `backup-store-drop.test.mjs`
promise: A migration that drops tables runs only after a backup was made and checked in the store in that same run (#5819): a store that does not answer, or one cut off while the backup is made, migrates and drops nothing.
runtime: 50 s
also guarded by: —
decision: new (#5819)
