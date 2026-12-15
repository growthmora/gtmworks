file: `plan-board-speed.spec.ts`
promise: The Plan board opens and writes without waiting (#3419)
promise, with the Add-on on each lane's database through its own role.
promise: In the browser: a board is drawn and its cards open while its live connection is refused (#3089); a comment, a tick and a move are drawn before the Add-on answers and kept once it does; one it refuses is said failed and put back as the board holds it (ADR 0064); and the page sends its timing lines (an open, a card opened and each write), which the Add-on takes.
runtime: 1 min
also guarded by: plan-board-member-agents.test.mjs (the Add-on's timing lines' shape)
decision: new (#3419)

## Cases
| `plan-board-speed.spec.ts` "a board is drawn and its cards open while its live connection is refused (#3089, #3419)" | stays | The live socket refused is the browser's own, through the gate. |
| `plan-board-speed.spec.ts` "a comment, a tick and a move are drawn before the Add-on answers, and kept once it does (#3419)" | stays | The held request is the browser's own, and drawing before it is the page's. |
| `plan-board-speed.spec.ts` "a comment, a tick and a move the Add-on refuses are said and put back as the board holds them (#3419, ADR 0064)" | stays | The refusal reaches the page as the browser's answer. |
| `plan-board-speed.spec.ts` "the page sends what it measured, and the Add-on takes it: an open, a card opened and each write (#3419)" | stays | The timing lines are measured by the browser's own clock and sent through the gate. |
