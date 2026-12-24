file: `phone-keyboard-room.spec.ts`
promise: With a phone's keyboard open the page is shorter, never covered: the message and a Plan card's comment being written are in sight, the tab bar and the card's own bar step aside for them, and both are back once the keyboard is closed, never at the press that leaves the field, so the comment is sent at the first press.
runtime: 8 s
also guarded by: phone-viewport.test.mjs (what the page tells the phone)
decision: new

## Cases
| `phone-keyboard-room.spec.ts` "with a phone's keyboard open, the field written in is in sight and the bars under it step aside until it is closed" | stays | The shell, a chat and the Plan board's frame at a phone's size and the keyboard's height: no component draws them together. |
