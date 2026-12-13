file: `settings-engine-fanout.spec.ts`
promise: #2478: with a seeded Company of 20 Agents, each with its own profile, and a fake Engine whose every call takes 150 ms, each Settings section (Models, Apps, Company, Learning, Routines, Company knowledge) has no «Reading…» left, and no read still open of a part that showed nothing, one second after its page drew, with every profile holding the Company's OpenCode Go key and the Engine's reveal route admitting five reveals per 30 seconds, as production's does (#2478, the reading after the one call) (the spec runs in project `alone`, one worker, #1945).
promise, on a Company with its shared space recorded (#3109): parts the page draws from the web process's last good read leave nothing to read for a person, and each read behind them answers, none in an error, each within a second of its own ask and all within three seconds of the page; reads are counted per page.
promise, with the plugin answering every batch's routes two at a time, each holding its place 5 ms (#3216): Providers shows its real controls (the connected accounts, the default model, speech-to-text, whether the Agents answer) with no «Reading…» within a second of its page drawing on a cold visit (a save dropped every kept read) and on one that kept the models but not the keys or the sign-ins; each part is then read fresh, none in an error; the parts ask no route of the Engine twice but a revealed key; the reads behind the kept parts are asked only once the keys and the sign-ins are read; each part's timings (asked, answered, its Server-Timing) are reported.
promise, #3264, #3274: Providers' cold visit with both sign-ins on the root asks the sign-ins in one call holding each of the 20 profiles' own beside the root's; a last cold visit with Claude alone on the root, which uses the profiles' own, asks them in that same one call (no second call after the root's answer) and also shows the real controls within a second of drawing.
promise, #3228: on Settings › Providers with only the Company's apps list kept by the web process, the list's read of the Engine is asked only after the keys and the sign-ins are read.
runtime: 75 s
also guarded by: engine-read-plans.test.mjs (one call per part)
also guarded by, plugin-profile-reads.test.mjs
decision: new
decision, extended (#3216)
decision, extended (#3264)
decision, extended (#3274)

## Cases

| `settings-engine-fanout.spec.ts` "with every Engine call taking 150 ms, each Settings section of a Company of 20 Agents has nothing left to read a second after its page drew" | stays | Only the whole app with a slow Engine shows how long a person waits for a part, from the page's draw to its last «Reading…». |
| `settings-engine-fanout.spec.ts` "Providers shows its real controls within a second of drawing on a cold visit and on one that kept the models but not the keys or sign-ins" | stays | Only the whole app shows the browser's queue, the web process's shared answers and the plugin's two places working together on one page (#3216). |
| `settings-engine-fanout.spec.ts` "on Settings › Providers with only the apps list kept, its read of the Engine is asked after the keys and the sign-ins are read" | stays | Only the whole app shows the order the Shell's apps read and Settings' lazy parts reach the Engine in on a real page load. |
