file: `plan-board-card-look.spec.ts`
promise: A Plan card in gtmworks's new look (#3703, spec #3698, design-reference-layout), in the Work page's Plan tab, in English, each control found by its role and name:
promise, on a computer the card opens as a 600 px side peek at the window's end edge under the board's head with the board beside it, Open full gives it the page, the size chosen is kept for the next card, and a phone shows it as the whole screen with no size to choose;
promise, the Labels, Members and Attachment popovers and the Actions menu open inside the window at 1440 and 390 wide, and neither the frame's page nor the shell's scrolls;
promise, a long description folds behind Show more and opens with Show less, and its editor's Text styles, More formatting and Formatting help write a heading, struck text and show the help;
promise, an attachment's Comment opens the comment box with a link to it, Attach's box narrows what was attached recently and says when nothing matches, @card mentions everyone on the card, and a reaction is picked from every emoji the editor names, by its name;
promise, and a Viewer's custom field is drawn disabled with their next step and no Edit or Delete of a comment is offered them, a comment is edited and deleted by its author and deleted by a Company Administrator who is offered no Edit of it, and a vote is the person's own.
runtime: 90 s
also guarded by: plan-board-comments.spec.ts (who may edit and delete a comment, and which emoji a reaction may be, through the gate), plan-board-custom-fields.spec.ts (a Viewer's value refused), layout-walk.spec.ts and role-check.spec.ts (the card's walk and role check)
decision: new (#3703)

## Cases

| `plan-board-card-look.spec.ts` "on a computer the card opens as a side peek beside the board, opens full and back, and keeps the size chosen; on a phone it is the screen" | stays | New (#3703): the peek's place beside the real board, the size kept in the browser and the phone's whole screen are the real page's layout. |
| `plan-board-card-look.spec.ts` "each popover of the card opens inside the window and never scrolls the page, at ${size.width}" | stays | New (#3703): where a popover stands and whether a page scrolls are the real browser's, at 1440 and 390 wide. |
| `plan-board-card-look.spec.ts` "a long description folds behind Show more; its editor has Text styles, More formatting and Formatting help" | stays | New (#3703): the fold drawn over the real description and the editor's menus writing into its real box. |
| `plan-board-card-look.spec.ts` "an attachment is commented on, Attach's box narrows what was recent, @card mentions everyone on the card, and a reaction is any emoji the editor names" | stays | New (#3703): the comment box, Attach's Recent read from the Add-on, the @ suggestions and the emoji grid are the real page's, saved through gtmworks's gate. |
| `plan-board-card-look.spec.ts` "a Viewer's custom field is disabled with their next step; a comment is edited and deleted by its author and deleted by a Company Administrator; a vote is the person's own" | stays | New (#3703): three people signed in through the real sign-in, each offered what their role lets them, the server's answer read back through the gate. |
