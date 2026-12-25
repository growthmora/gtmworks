file: `whiteboards-tasks.spec.ts`
promise: A branch of a whiteboard becomes Tasks that wait for each other (#5149, ADR 0093), read back from the test Engine: ten nodes by one press, the next ready by itself, an arrow side by side, nothing made twice through a lost answer, a second press and a reload, two people on one board, a Viewer refused, the Activity log, and a phone.
runtime: 1 min
also guarded by: whiteboard-branch-tasks.test.mjs, whiteboard-tasks.test.mjs, components/whiteboard-tasks.test.tsx
decision: new (#5149)

## Cases

| `whiteboards-tasks.spec.ts` "ten nodes become ten Tasks by one window and one press, each waiting for the right one, and the next becomes ready by itself" | stays | The Engine's own links and statuses, the whiteboard's change number before the press, and the log rows in the database. |
| `whiteboards-tasks.spec.ts` "side by side an arrow still holds its two; an answer lost, a second press and a reload in the middle make no Task twice" | stays | Requests cut off between the browser and the real server, and two at once. |
| `whiteboards-tasks.spec.ts` "two people on one board: the second sees the nodes joined as they are made and cannot make them again; a Viewer has no such act" | stays | Three sessions, the live socket and the Role read from the database. |
| `whiteboards-tasks.spec.ts` "on a phone, with long Arabic and English titles, the branch is corrected and made by touch" | stays | Touch at 390 on the real page, whose stylesheets the component test does not load. |
