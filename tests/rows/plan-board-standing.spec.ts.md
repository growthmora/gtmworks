file: `plan-board-standing.spec.ts`
promise: A person whose standing on a Plan board changes while it is open sees what they may see and is offered what they may do, with no reload of theirs and none of their words lost (#4242)
promise, with two people signed in: one taken off a board, or whose board is deleted, is shown none of it, the open card included; one made an Observer and a Member again is offered each role's own acts and hears the board's changes after each; and a comment being written while an Admin changes the board's Company editing stays until it is saved, and the page is then drawn again.
runtime: 25 s
also guarded by: plan-board-roles.spec.ts (what each role is refused at the gate), plan-board-live.spec.ts (a socket that drops)
decision: new (#4242)

## Cases
| `plan-board-standing.spec.ts` "a person taken off a board, or whose board is deleted, is shown none of it, its open card included (#4242)" | stays | New (#4242): the socket the gate closes and the page it leaves are the browser's own. |
| `plan-board-standing.spec.ts` "a person given another role on a board is offered what it lets them do, and hears its changes, with no reload of theirs (#4242)" | stays | New (#4242): the hello that names the new role comes through the gate and the Add-on's real socket. |
| `plan-board-standing.spec.ts` "a board whose settings change under someone writing keeps their words until they are saved (#4242)" | stays | New (#4242): a page loaded anew by itself is only seen in a browser. |
