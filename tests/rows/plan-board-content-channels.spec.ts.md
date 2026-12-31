file: `plan-board-content-channels.spec.ts`
promise: A Plan card's channels are written one at a time, one answer covers them all, and every version keeps what it held (#5840)
promise: Through gtmworks's gate on the real database: people and a member Agent write channels before a submission and after it; two at once lose nothing, and one written over is refused with what it says now; a rule on the one answer runs once; a file of two versions is one row, and leaves the present alone; a card submitted before the section was there keeps its rows and its answers through the migration.
runtime: 20 s
also guarded by: plan-board-stages.spec.ts (a rule on an answer), plan-board-content.spec.ts (what a submission keeps)
decision: new (#5840)

## Cases
| `plan-board-content-channels.spec.ts` "through the gate, people and a member Agent write a card's channels before it is submitted, two at once lose nothing, and one written over is refused with what it says now (#5840)" | stays | Two transactions on one card's rows, and the Agent's own route, are the database's and the gate's. |
| `plan-board-content-channels.spec.ts` "through the gate, one answer covers every channel of a piece, a rule on it runs once, and it stands only for the channels it was given for (#5840)" | stays | The rule runs from the Add-on's own clock on the real database. |
| `plan-board-content-channels.spec.ts` "through the gate, a file of two versions is one file, taking it out of the present content leaves the older version whole, and a copy of the card has its channels with files of its own (#5840)" | stays | The attachments are rows of the real database, and the copy's files are made in its storage. |
| `plan-board-content-channels.spec.ts` "the migration gives a card submitted before it the channels of its newest version, and moves no card and changes no submission or answer (#5840)" | stays | The migration is run by Postgres on rows of the old shape. |
