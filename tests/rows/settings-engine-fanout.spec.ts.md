file: `settings-engine-fanout.spec.ts`
promise: #2478: with a seeded Company of 20 Agents, each with its own profile, and a fake Engine whose every call takes 150 ms, each Settings section (Models, Apps, Company, Learning, Routines, Company knowledge) has no «Reading…» left, and no read of its parts still open, one second after its page drew (the spec runs in project `alone`, one worker, #1945).
runtime: 30 s
also guarded by: engine-read-plans.test.mjs (one call per part)
also guarded by, plugin-profile-reads.test.mjs
decision: new

## Cases

| `settings-engine-fanout.spec.ts` "with every Engine call taking 150 ms, each Settings section of a Company of 20 Agents has nothing left to read a second after its page drew" | stays | Only the whole app with a slow Engine shows how long a person waits for a part, from the page's draw to its last «Reading…». |
