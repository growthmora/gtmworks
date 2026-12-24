file: `plan-board-roles.spec.ts`
promise: Who is on a Plan board and who may see it (#1370, spec #1365 stories 14-16, "Board roles")
promise, with the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise: At the Add-on's HTTP interface through gtmworks's gate, for every role: an Observer is refused every change of lists and Plan cards (403 readOnly) and of the board's visibility, members, invite link and requests to join (403 adminOnly)
promise; a Company Viewer on the board is refused every change before the board is asked (403 readOnly) and is offered and given Observer alone; a Member changes lists and Plan cards and nothing of the board's settings or members; someone of the Company not on a private board gets the missing page for its read, members, activity and every change, and does not see it among the boards; a Company Administrator not on a private board reads it and acts as its Admin; a Company board is read by every Member of the Company, who changes nothing until on it; a public board is read signed out, read only, and nothing else of it or the Company is; each refusal leaves no activity.
promise: An Admin finds people of the Company by part of a name or a whole email (never by part of one, and no email answered back)
promise, an Arabic name however it was typed
promise, listed in the order names are read
promise, invites them by id or email with a role, changes roles (a Viewer only to Observer)
promise, removes them, and the board keeps one member who acts as Admin (the last is never demoted, removed or let go; a Company Viewer given Admin counts as the Observer they act as)
promise; a Company Administrator on the board is listed as and counts as its Admin whatever they were given, leaves no board they are not on and may ask to join one; a member leaves; the invite link is made with Member or Observer (never Admin)
promise, its role changed with its address kept, joined by (a Viewer as Observer)
promise, and deleted so its address leads nowhere; a request to join is asked from a private board's address, seen by Admins alone, approved with a role or declined; each of these is in the board's activity with its author.
promise: In the browser, in English and in Arabic right to left: an Admin makes a private board, shares it by name as a Member from the Share dialog (a Viewer offered Observer alone)
promise, makes an Observer's invite link, the Viewer joins by it and reads the board changing nothing; someone not on it sees "This board is private" and asks to join, the Admin approves them as a Member from Join requests, changes another's role, and makes the board public; someone signed out reads it by its address with nothing of the Company around it; the new Member leaves from the Share dialog; made private again, the signed-out address goes to sign-in and back.
promise: The board's invite links and requests to join are in the activity its Admins read and in no one else's (as on its socket).
promise: A list moves to another board only when the person is a Member or Admin of both: to a private board they are not on it is refused as no board (400 boardInvalid)
promise, to a Company board they only read and from a board they observe it is refused (403 readOnly)
promise, and a refused move leaves no activity.
promise: The boards listed carry the person's role on each (none on a board they only read; Admin on every one for a Company Administrator; Observer at most for a Company Viewer)
promise, and the Move list panel offers, in English and in Arabic, only the boards they are a Member or Admin of: not a Company board they only read, one they observe, or a private one they are not on (#1642).
promise: A members read that set out before a visibility change was sent, or while it was on its way, answered after it was saved, does not draw the visibility it read, and the visibility menu opened over the Share dialog has every choice on top where the two overlap..
promise: A person's read of a board says too whether they star and watch it, may comment and may add members (#1381).
promise: Everyone whose name fits is offered for a board, not the first ten.
runtime: 60 s
also guarded by: plan-board-addon.test.mjs (a visitor at the Add-on alone)
also guarded by, plan-board.spec.ts (the gate)
also guarded by, plan-board-board.spec.ts (lists and Plan cards)
decision: new (#1370)
decision, extended (#1381)

## Cases
| `plan-board-roles.spec.ts` "through the gate, every role on a board is refused what it may not do, and a refusal leaves no activity" | stays | Each Role comes from the gate's read of the real database on each request, and the board's roles and visibility are the Add-on's rows in its own schema; a signed-out read goes through the real gate. |
| `plan-board-roles.spec.ts` "through the gate, a list moves to another board only when the person is a Member or Admin of both, and a refused move leaves no activity" | stays | Both boards' locks and each role are read from the real database through the gate, in the order the store locks them. |
| `plan-board-roles.spec.ts` "through the gate, an Admin invites by name or email, changes roles, removes, keeps an invite link and answers requests; a member leaves; a board keeps an Admin" | stays | People and their emails come from gtmworks's tables through the Add-on's view in the real database; the activity is the Add-on's own record there. |
| `plan-board-roles.spec.ts` "an Admin shares a private board by name, by invite link and by a request, and makes it public" | stays | The Share dialog, the invite link's address and a signed-out visit are the browser's, through the frame and the gate. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-roles.spec.ts` "an Admin shares a private board by name, by invite link and by a request, and makes it public, in Arabic" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-roles.spec.ts` "an Admin shares a private board by name, by invite link and by a request, and makes it public" keeps the proof. |
| `plan-board-roles.spec.ts` "someone signed out, or no Member of the Company, opens a public board's card at its own address, and no other board's" | stays | A Plan card's address is the frame's and the gate's, the card's board and visibility read from the real database, and the card open on its board and closed to the board's address is the browser's (#1644). |
| `plan-board-roles.spec.ts` "a read of the board's members that set out before the change was sent does not draw the visibility it read" | stays | The order of the two answers is the browser's: the held read is the page's own request, through the frame and the gate; which element a press at the dialog's Close and at the visibility control reaches, under the blanket, is the browser's layout. |
| `plan-board-roles.spec.ts` "a read of the board's members that set out while the change was on its way does not draw the visibility it read" | stays | As above, the change itself held until the read has set out. |
| `plan-board-roles.spec.ts` "the Move list panel offers only the boards the person may change" | stays | Each person's role on each board is read from the real database through the gate, and the picker is the page's own, in the frame. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-roles.spec.ts` "the Move list panel offers only the boards the person may change, in Arabic" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-roles.spec.ts` "the Move list panel offers only the boards the person may change" keeps the proof. |
