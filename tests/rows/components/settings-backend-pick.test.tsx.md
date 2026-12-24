file: `components/settings-backend-pick.test.tsx`
promise: Settings › Tools' "Videos are made with" (#3778): Agents for whom nothing was picked are never said to be unread, a backend is drawn as in use only when one is, the only one offered can be picked, and an Agent whose profile did not answer is still named.
runtime: 2 s
also guarded by: `video-provider.test.mjs` (the read and the apply on the server)
decision: new
