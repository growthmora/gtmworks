file: `studio.spec.ts`
promise: One post goes the whole way through the server and the database: a Contributor writes and sends it and is refused when they approve it, a Manager finds it counted on the rail and drawn on Today and approves it there, and any writer marks it published with its link (lab).
promise: A Viewer reads the Studio and every write of theirs is refused by the server; someone who is not signed in reads nothing.
runtime: 20 s
also guarded by: studio-posts.test.mjs and the migrations' verify files (each act per Role), components/studio.test.tsx and components/today.test.tsx (the pages)
decision: new (lab)

## Cases

| `studio.spec.ts` "a Contributor writes a post, a Manager approves it on Today, it is published by hand and its numbers are kept" | stays | Added by the lab. The one walk of the whole loop through the server, the database and two people's browsers. |
| `studio.spec.ts` "a Viewer reads the Studio and the server refuses every write of theirs; a stranger to the Company reads nothing" | stays | Added by the lab. The refusals are the routes' own, asked with a real session. |
