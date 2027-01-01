file: `plan-board-review-rules-page.spec.ts`
promise: A list says what happens to a card that enters it, each card says whether it was sent to review, and an answer no rule routes is offered one (#5841)
promise: In the browser at 1440 and 390 px by the keyboard alone: a ready-made set is mapped to lists named in Arabic and English and added, the list's line follows its rule as it is changed, turned off and deleted, the reviewer's page counts the cards not sent and leads to them, and the rule editor asks for a reviewer when there is none; a finger does the same with the client set.
runtime: 1.5 min
also guarded by: plan-board-review-rules.spec.ts (what the store does), plan-board-content-plain.spec.ts (a board with none of it)
decision: new (#5841)

## Cases
| `plan-board-review-rules-page.spec.ts` "at 1440 px an Admin adds the content set by the keyboard alone, the list says what it does, each card says whether it was sent, and an answer without a rule is offered one (#5841)" | stays | What the page draws as rules and cards change, and where the keyboard goes, are the browser's. |
| `plan-board-review-rules-page.spec.ts` "at 1440 px the rule editor offers Send to review by the keyboard alone, asks for a reviewer when there is none, and a button says what was missing (#5841)" | stays | The editor's fields and what a press says are drawn by the page. |
| `plan-board-review-rules-page.spec.ts` "at 390 px an Admin adds the content set by the keyboard alone, the list says what it does, each card says whether it was sent, and an answer without a rule is offered one (#5841)" | stays | The same on a phone's layout, where each target's size is the browser's too. |
| `plan-board-review-rules-page.spec.ts` "at 390 px the rule editor offers Send to review by the keyboard alone, asks for a reviewer when there is none, and a button says what was missing (#5841)" | stays | The same on a phone's layout, where each target's size is the browser's too. |
| `plan-board-review-rules-page.spec.ts` "at 1440 px a finger adds the client set, offers a rule for an answer, writes Send to review and opens a list's rules from its line (#5841)" | stays | A finger's presses are the browser's. |
| `plan-board-review-rules-page.spec.ts` "at 390 px a finger adds the client set, offers a rule for an answer, writes Send to review and opens a list's rules from its line (#5841)" | stays | The same on a phone's layout. |
