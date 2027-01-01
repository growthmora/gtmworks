file: `plan-board-content.spec.ts`
promise: A Plan board's one content reviewer answers its finished content a piece at a time (#5555)
promise, with the Add-on on each lane's database through its own role and the real storage.
promise: At the Add-on's HTTP interface through gtmworks's gate: only the named reviewer's own session answers, never an Admin, another Member, an Observer, a Guest, an Agent, a rule, or a reviewer replaced or taken off the board
promise; a submission keeps each channel's text and attachments in order or is refused with its reason; only a card's newest submission that is still what the card holds is in the feed and the count; an answer is kept once with its reasons and note or neither, moves and schedules nothing, reaches the submitter and the Agent that submitted, and a rejected card waits for the reviewer to allow it.
promise: An attached MP4 is read a range at a time by whoever reads the board and by nobody else.
promise: In the browser at 1440 and 390 px, by keyboard too: the button and its count, the channels and their pictures in order, the video that plays and is sought in but never starts by itself, the three answers, a save that fails and is retried once, a note kept over a reload, a picture that does not load holding Accept off, a piece that changed while open, a reviewer replaced meanwhile, the empty state, and the card's own form, section and answers live.
runtime: 1.5 min
also guarded by: plan-board-files.test.mjs (what a video is and how a range is asked for)
also guarded by, plugin-plan-member.test.mjs (the Agent's tool)
decision: new (#5555)

## Cases
| `plan-board-content.spec.ts` "through the gate, only the board's named reviewer answers: an Admin, another Member, an Observer, a Guest, an Agent and a rule do not, nor someone replaced or taken off the board (#5555)" | stays | Each standing is the gate's and the store's read of the real database inside the write. |
| `plan-board-content.spec.ts` "through the gate, a submission keeps what was submitted or is refused with its reason, and only a card's newest one that is still what the card holds waits (#5555)" | stays | What ends a wait is the real schema's triggers. |
| `plan-board-content.spec.ts` "through the gate, an answer is kept once with its reasons and note or neither, moves and schedules nothing, and is read by the team, by the Agent that submitted and in the submitter's notifications (#5555)" | stays | Two answers at once meet at the board's lock in the real database. |
| `plan-board-content.spec.ts` "an attached MP4 is read a range at a time from the Company's own storage by whoever reads the board, and by nobody else (#5555)" | stays | The range is the real storage's own answer. |
| `plan-board-content.spec.ts` "the reviewer opens Review content from the board at 1440 px, sees each piece as its audience will, and accepts, requests changes and rejects until none is left (#5555)" | stays | The carousel, the player and the keyboard are the browser's. |
| `plan-board-content.spec.ts` "the reviewer opens Review content from the board at 390 px, sees each piece as its audience will, and accepts, requests changes and rejects until none is left (#5555)" | stays | A phone's layout keeps the three answers in reach at the foot of the screen. |
| `plan-board-content.spec.ts` "in the feed, Accept waits for every picture, a piece that changed says so and keeps the words, a bare request for changes is saved on a retry, and a reviewer replaced meanwhile answers nothing (#5555)" | stays | A load that fails, and a change under an open page, are seen only in a browser. |
| `plan-board-content.spec.ts` "a board Admin names the reviewer in the board menu, a card is submitted from its own page, and the team sees the answer there as it is given (#5555)" | stays | The answer reaches the open card through the live stream. |
| `plan-board-content.spec.ts` "in the board menu, an Admin passes people with the arrow keys and names only the one they save (#5887)" | stays | A closed select that changes with each arrow press is the browser's own. |
