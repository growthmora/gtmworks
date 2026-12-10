file: `plan-board-filter.test.mjs`
promise: The board's filter as the page applies it (#1390, spec #1365 story 75): every option of the reading (no members, the person's own cards, each member; marked complete or not; no dates, overdue, due in the next day, week or month; no labels, each label; active in the last week, two weeks or four weeks, or without activity in the last four weeks) narrows a board's cards; Any match shows a card matching any option and Exact match one matching every option, the keyword always narrowing over the card's name, description, label and member names; the filter goes to the board's address and back, and an option not understood is left out.
promise: Text is folded so Latin accents, Arabic marks, tatweel and the hamza on an alef do not count.
runtime: 0.1 s
also guarded by: plan-board-filter.spec.ts (the filter in the browser through the gate)
decision: new (#1390)
