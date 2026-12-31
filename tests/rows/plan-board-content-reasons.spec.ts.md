file: `plan-board-content-reasons.spec.ts`
promise: Each Plan board has its own list of reasons for its reviewer's answers (#5838)
promise: Through gtmworks's gate on the real database: an answer keeps its reasons' words whatever the list says since, and one given before boards had a list reads as it did; two people changing the list at once lose nothing; a Member, an Observer and an Agent neither read nor change it.
promise: In the browser at 1440 px by the keyboard alone and at 390 px by touch: an Admin changes the list in the board's menu and the reviewer in Review content; a chosen reason removed meanwhile loses no answer and is said; an emptied list hides the reasons and leaves the note.
runtime: 1 min
also guarded by: plan-board-content-parts.test.mjs (the list's limits and its order)
decision: new (#5838)

## Cases
| `plan-board-content-reasons.spec.ts` "through the gate, an answer keeps its reasons' words whatever the list says since, two people changing it lose nothing, and only an Admin and the reviewer change it (#5838)" | stays | Two changes at once meet at the board's lock in the real database, and an old answer is a row of the old shape. |
| `plan-board-content-reasons.spec.ts` "at 1440 px an Admin changes the reasons in the board's menu and the reviewer in Review content, by the keyboard alone, and an emptied list leaves the note alone (#5838)" | stays | The keyboard's place after each change and a list changed under an open page are seen only in a browser. |
| `plan-board-content-reasons.spec.ts` "at 390 px an Admin changes the reasons in the board's menu and the reviewer in Review content, by touch, and an emptied list leaves the note alone (#5838)" | stays | A finger's targets and the window over Review content are the browser's. |
