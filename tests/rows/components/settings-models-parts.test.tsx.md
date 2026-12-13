file: `components/settings-models-parts.test.tsx`
promise: Settings → Models part by part (#791, ADR 0030): a part on its first read says «Reading…» (بنقرا… in Arabic) while the others fill in; a part whose read fails with no good read shows its own line and the others stay; a failed read with a last good read keeps it and says it is being read again.
promise, a sign-in read whose key pool was unread shows its sign-ins, a new account among them, and only the keys' quota is read again; a stopped Engine's answer replaces a kept list and says the Engine is not running (#2997).
promise, a stopped Engine's answer is asked again while the tab is open and the list replaces it once the Engine is back, and a key quota read that fails after a good one says the list is read again (#3109).
runtime: —
also guarded by: settings-models-parts.spec.ts (on the app, with the fake Engine holding one read)
decision: new
decision, extended (#2997)
