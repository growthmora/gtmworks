file: `plan-board-focus.spec.ts`
promise: A Plan board's Focus shows what waits for whom, and its Calendar shows one piece once (#5556)
promise, through gtmworks's gate on the real database: a card is in Focus by its submission and answer alone, whatever its list, title, ticks and votes say; what waits is the reviewer's own feed; on hold leaves the feed until it is taken off; nothing but Review content answers; an Observer and a Guest Observer change nothing.
promise: The schedule list is kept by its id through a rename and a move, and ends when it is archived.
promise: In the browser at 1440 and 390 px: the sections and their numbers, by keyboard and live from another window; cards joined as one piece and due at one minute are one Calendar entry in the person's own time zone, moved whole or not at all; the Table's keyword finds a card by its number and by its list's name.
runtime: 1.5 min
also guarded by: plan-board-pieces.test.mjs (which cards are one entry)
also guarded by, plan-board-filter.test.mjs (the keyword)
decision: new (#5556)

## Cases
| `plan-board-focus.spec.ts` "one card of each kind is in the section its submission says or in none, whatever its list, title and ticks say, and what waits is the reviewer's own feed (#5556)" | stays | What waits is read by the same store function as the feed, from the real submissions. |
| `plan-board-focus.spec.ts` "Focus records no answer, and a list, a title, a rule, a vote and an Agent put no card among the answered ones (#5556)" | stays | The rules, votes and Agent's tools act on the real database, and no answer is written. |
| `plan-board-focus.spec.ts` "an Observer reads Focus and changes nothing: holding, joining channels and naming the schedule list are refused to an Observer and a Guest Observer on the server (#5556)" | stays | Each refusal is the store's read of the real member row. |
| `plan-board-focus.spec.ts` "an Admin names the schedule list in the board menu, a Member puts a card on hold with why and takes it off, and an Observer sees Focus with nothing to change (#5556)" | stays | The menu, the hold's form and the live stream to another person's page are the browser's. |
| `plan-board-focus.spec.ts` "in the board menu, an Admin passes lists with the arrow keys and names only the one they save as the schedule list (#5891)" | stays | A closed select that changes with each arrow press is the browser's own. |
| `plan-board-focus.spec.ts` "at 1440 px Focus shows each kind in its section, by keyboard too, follows the feed in another window with no reload, and says when it is empty (#5556)" | stays | Sections, their numbers and the live stream are drawn in the browser. |
| `plan-board-focus.spec.ts` "at 390 px Focus shows each kind in its section, by keyboard too, follows the feed in another window with no reload, and says when it is empty (#5556)" | stays | Sections, their numbers and the live stream are drawn in the browser. |
| `plan-board-focus.spec.ts` "at 1440 px the Calendar shows two joined cards due at one minute as one entry in the person's own zone, and moves both or neither (#5556)" | stays | The entry, its time zone and its drag are the browser's. |
| `plan-board-focus.spec.ts` "at 390 px the Calendar shows two joined cards due at one minute as one entry in the person's own zone, and moves both or neither (#5556)" | stays | The entry, its time zone and its drag are the browser's. |
| `plan-board-focus.spec.ts` "at 1440 px a keyword in the Table finds a card by its title, its number alone and its list's name, in Arabic and English, and its row opens it (#5556)" | stays | The Filter and the Table are drawn in the browser. |
| `plan-board-focus.spec.ts` "at 390 px a keyword in the Table finds a card by its title, its number alone and its list's name, in Arabic and English, and its row opens it (#5556)" | stays | The Filter and the Table are drawn in the browser. |
