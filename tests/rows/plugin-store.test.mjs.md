file: `plugin-store.test.mjs`
promise: The first writes to the plugin's new store of a profile no longer fail when several come at once (#4962): an opening told `database is locked` is made again for about five seconds, and any other fault is told at once.
promise: No file of gtmworks's plugin but `store.py` opens the store, so no new one can bring the fault back.
runtime: 0.1 s
also guarded by: `./ci.sh plugin-store` (`docs/engine-probes/plugin-store/run.sh`: four files of the plugin open 300 new stores at once in the pinned Engine)
decision: new (#4962)
