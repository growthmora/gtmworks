file: `plugin-ad-spend.test.mjs`
promise: #4198: a Company's ad spend is read whole from its Meta Ads app or not shown: only the two read tools named in the plugin are ever called, every page is read, an app that fails, is signed out, answers cut or in an unknown shape is unread and never zero, two currencies are never added, a reading is kept for a while unless a fresh one is asked, and two Companies on one Engine never see each other's accounts or figures.
runtime: 0.3 s
also guarded by: docs/engine-probes/app-read/run.sh (the same plugin on the pinned Engine), numbers-spend.test.mjs (who may ask)
decision: new (#4198)
