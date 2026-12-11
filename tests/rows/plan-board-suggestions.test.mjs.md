file: `plan-board-suggestions.test.mjs`
promise: The Automation panel's three suggestions, the page's side without a browser (#2595).
promise, each is drawn from the board's own lists (a card moved into the second list is due in two days, a card marked complete moves to the last list, the first list is sorted by due date every morning), and is a rule the store keeps exactly as written, so the board's own rule reads as Added.
promise, a suggestion is Added by a rule of its trigger and actions alone, whatever the rule is named and whichever clock it was made on, and addable again once its rule is gone; a board with no list is offered none; the name a suggestion makes its rule is at most 100 characters.
promise, the video overview's address is made from where the install says its guides are, and is none where it says none.
runtime: 0.2 s
also guarded by: plan-board-automation-more.spec.ts (each suggestion made and marked Added in a browser)
decision: new (#2595)
