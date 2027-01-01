file: `get-store-update.test.mjs`
promise: An update of an install that names a backup store (#5819): the store's last good backup is the one it trusts for the 26 hours, takes when it needs a full one, and goes back to in place; a store that does not answer stops only an update that needs a full backup, before any change, and one that stops in the middle of going back is gone on with; what was written since an earlier try's backup is saved first; and the seventh good night removes the archives gtmworks made here and nothing else.
runtime: 20 s
also guarded by: install job (`updater`)
decision: new (#5819)
