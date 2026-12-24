file: `plan-board-kept-words.spec.ts`
promise: What a person was writing on a Plan card when a phone threw the page away is back when the card is opened again: its description, with the line that says it is unsaved and the newer text when somebody changed it since, and its comment, in its open box; each is saved once and then brought back no more.
promise: Words left with Cancel are not brought back, and another person signing in on the same browser finds none of them kept.
runtime: 25 s
also guarded by: components/unsent-draft.test.tsx (the app's own boxes)
decision: new

## Cases
| `plan-board-kept-words.spec.ts` "a description and a comment half written when the phone threw the page away are back on the card, saved once, then gone" | stays | The words outlive a real page, in the browser's own storage, and are saved through the gate. |
| `plan-board-kept-words.spec.ts` "words left on purpose are not brought back, one closed with its card is, and nobody else signing in on that browser sees them" | stays | Two sign-ins on one browser profile. |
