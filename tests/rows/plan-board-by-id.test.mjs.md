file: `plan-board-by-id.test.mjs`
promise: A control of the open card drawn before the board was read again writes on the card the board holds when it is used, taken by its id (#2546's rule made general, #3082, ADR 0064): a title typed is saved there, the due tick marks it complete at once, an archive keeps its name now, a merge takes the merged card off its list and no other, and an item being edited stays open with what was typed when a read draws the card again; a repeat's due tick or complete circle sends the date drawn, even when a save's answer moved the card on while a form kept them drawn, an attachment's name form left untouched saves nothing over a newer name, and an item's name being typed when the card closes is saved
runtime: 0.4 s
also guarded by: `plan-board-card-actions.spec.ts` and the disorder run (`.github/workflows/disorder.yml`)
decision: new (#3082)
