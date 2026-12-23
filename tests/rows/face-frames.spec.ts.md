file: `face-frames.spec.ts`
promise: The faces' cost (#697, spec #694): sixteen Agents in the sidebar, each a 56px face moving, two of them working (each on a Turn held open on the Engine's socket, #1511)
promise, on a CPU slowed four times, with the pointer resting near them, keep 50 frames a second or more, and add no long task (windows with the faces, against windows with the faces off the page).
promise: Runs in the `chat-open` job with a machine to itself, on a pull request too.
promise: The two working Agents' Conversations hold their open Engine Run on the row since #883.
runtime: 70 s
also guarded by: components/face-life.test.tsx (what moves and what stays still)
decision: new (#697)

## Cases

| `face-frames.spec.ts` "sixteen moving faces of 56px, two working, keep 50 frames a second on a CPU slowed four times, and add no long task" | stays | The faces' cost on the whole app (#697): only a real page with the sidebar's sixteen faces, their looks, their states from the database and the life module running shows what the browser pays for them, on a CPU slowed as the spec asks. |
