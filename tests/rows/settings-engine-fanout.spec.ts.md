file: `settings-engine-fanout.spec.ts`
promise: #2478: with a seeded Company of 20 Agents, each with its own profile, and a fake Engine whose every call takes 150 ms, each Settings section (Models, Apps, Company, Learning, Routines, Company knowledge) has no «Reading…» left, and no read still open of a part that showed nothing, one second after its page drew, with every profile holding the Company's OpenCode Go key and the Engine's reveal route admitting five reveals per 30 seconds, as production's does (#2478, the reading after the one call) (the spec runs in project `alone`, one worker, #1945).
promise, on a Company with its shared space recorded (#3109): parts the page draws from the web process's last good read leave nothing to read for a person, and each read behind them answers, none in an error, each within a second of its own ask and all within three seconds of the page; reads are counted per page.
runtime: 30 s
also guarded by: engine-read-plans.test.mjs (one call per part)
also guarded by, plugin-profile-reads.test.mjs
decision: new

## Cases

| `settings-engine-fanout.spec.ts` "with every Engine call taking 150 ms, each Settings section of a Company of 20 Agents has nothing left to read a second after its page drew" | stays | Only the whole app with a slow Engine shows how long a person waits for a part, from the page's draw to its last «Reading…». |
