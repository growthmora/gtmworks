file: `plan-board-stages.spec.ts`
promise: A Plan board's card button shows and is pressed only in the lists it names, and a rule hears the reviewer's answer (#5657)
promise, through gtmworks's gate and the member tools' route on the real database: a button with no list is the one it was; with two it is refused in a third, also when the card leaves them as the press waits, and one whose lists are archived or moved away never becomes a button for every list; a list of another board is refused, an Agent's among them.
promise: Each answer sets off its own rule alone, once, though sent twice and met by two passes at once; a newer submission, a changed description or a submitted attachment gone before the run leaves the card as it is with why in the log; with no such rule an answer moves and schedules nothing; no rule or button records an answer.
promise: In the browser at 1440 and 390 px, by keyboard and with a long Arabic and English list name: the lists are chosen, the button follows the open card and its popover between lists, a page that missed the move is refused in words, the panel says why a button shows nowhere, and an accepted card moves on by itself.
runtime: 1.5 min
also guarded by: plan-board-buttons.test.mjs (the lists' shape)
also guarded by, plan-board-rules.test.mjs (which answer each trigger hears)
decision: new (#5657)

## Cases
| `plan-board-stages.spec.ts` "through the gate, a card button for two lists is pressed on their cards alone, a card that left them is refused under the lock, and one whose lists are gone never becomes a button for every list (#5657)" | stays | The card's list is read again in the run's own transaction, which only two real transactions show. |
| `plan-board-stages.spec.ts` "through the gate, each answer sets off its own rule once and neither of the others, however often it is sent and however many passes meet it, and with no such rule moves and schedules nothing (#5657)" | stays | Two processes' passes meet at the rule's lock in the real database. |
| `plan-board-stages.spec.ts` "through the gate, a rule changes nothing for an answer that no longer stands: a newer submission, a changed description or a submitted attachment gone before it ran, and its log says why (#5657)" | stays | What marks a submission changed is the real schema's triggers. |
| `plan-board-stages.spec.ts` "an Agent that manages the board makes a button for chosen lists and a rule for an answer, which run as it, and neither names a list of another board (#5657)" | stays | The tools' route, the permission and the lists are read together on the real database. |
| `plan-board-stages.spec.ts` "at 1440 px an Admin chooses a button's lists by keyboard, it follows the open card between lists, says why it shows nowhere, and the reviewer's answer moves the card on (#5657)" | stays | The focus, the live redraw of the open card and its popover, and a page whose socket is silent are the browser's. |
| `plan-board-stages.spec.ts` "at 390 px an Admin chooses a button's lists by keyboard, it follows the open card between lists, says why it shows nowhere, and the reviewer's answer moves the card on (#5657)" | stays | A phone's layout wraps the long name and keeps each choice a finger's height. |
