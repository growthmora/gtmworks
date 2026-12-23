file: `plan-board-guest-names.test.mjs`
promise: A Guest's Plan board page draws the people the board already names who are not its members, on a card, in a mention and in the CSV export, and never offers them; a live change that names someone it was not told of, takes a member off the board or makes a rule, has the board read again; a comment being edited names whom it mentions (#4452)
runtime: 0.5 s
also guarded by: plan-board-guests.spec.ts (what the store answers a Guest, through the gate)
decision: new (#4452)
