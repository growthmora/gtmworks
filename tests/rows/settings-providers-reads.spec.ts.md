file: `settings-providers-reads.spec.ts`
promise: Settings › Subscription and models judges each part's read in its own shape (#2997): an Owner whose model choices cannot be read (the Company's shared space not recorded yet, #3020) sees each Agent's model and its sub-agent limit, and only the pickers say their choices are unread; a ChatGPT account connected while the shared space's key pool fails shows at once, and only the keys' quota is read again until the pool answers; a stopped Engine's answer replaces the Providers list read before and says the Engine is not running.
runtime: 90 s
also guarded by: settings-part-good.test.mjs (the one definition), agent-models.test.mjs (the Models read with unread choices), company-profiles.test.mjs (a sign-in read whose pool fails stays good), components/settings-models-parts.test.tsx and components/settings-models.test.tsx (the browser's side)
decision: new

## Cases

| `settings-providers-reads.spec.ts` "an Owner whose model choices cannot be read sees each Agent's model and sub-agent limit, and the pickers say their choices are unread" | stays | Only the running app joins the database's unrecorded shared space, the Engine's profiles and the page that draws what was read. |
| `settings-providers-reads.spec.ts` "a ChatGPT account connected while the shared space's key pool fails shows at once, and only the keys' quota is read again" | stays | The route's kept read, the measure of an Engine call that failed and the browser's read of the quota alone only meet in the running app. |
| `settings-providers-reads.spec.ts` "a stopped Engine's answer replaces the Providers list read before, and says the Engine is not running" | stays | A refused connection to a stopped fake Engine, the web process's kept list drawn with the page and the read that replaces it only meet in the running app. |
