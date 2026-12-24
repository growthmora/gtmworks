file: `takeover.spec.ts`
promise: With pages open in a browser, a second web server takes over from the lane's own and gives back (#4494, ADR 0081): a reply being written is whole and drawn once, a permission request stays on its page and one press runs its tool once, a message sent at that moment is sent once, what the person was typing stays in the box and they go on typing, the Screen stays under their control, a card moves on the board, the Plan board's page and a Team chat's reply go on, no page loads again, and each journey's wait is reported and under 2 seconds.
runtime: 20 s
also guarded by: takeover.test.mjs (the crashes, the lost answers and two owners at once)
decision: new (#4494), in the project `alone`: it measures waits, which four lanes of two web servers each made up to 4.2 s of the machine's own

## Cases

| `takeover.spec.ts` "the new web server takes over: replies, a permission request, a message on its way and a draft go on in the open pages" | stays | New (#4494): three open Conversations across the takeover, one mid-reply with words in its box, one waiting on a permission request, one sending at that moment; each reply once and whole, the tool run once, the message in one session once, the box as typed, no page loaded again. |
| `takeover.spec.ts` "the one before takes it back: replies, a permission request, a message on its way and a draft go on in the open pages" | stays | New (#4494): the same with the lane's own web server taking back, as going back to the version before does. |
| `takeover.spec.ts` "the Screen, the board and the Team chat go on in their open pages, and control of the Screen stays the person's" | stays | New (#4494): the four live pages open their next connection by themselves; the person's mouse still reaches the Screen, a card moves on the board, the Plan board's socket is back, and the held Team chat Turn's reply is drawn once from one watch. |
| `takeover.spec.ts` "an open page of a signed-in person holds one socket to its own build" | stays | New (#4495): a version kept beside a newer one knows who still uses it by this socket. It names the build of the page's own files, a signed-out page opens none, and moving inside the app opens no other. |
