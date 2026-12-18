file: `plan-board-guests.spec.ts`
promise: Guests from outside the Company on the Plan board (#1371, spec #1365)
promise, with the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise: Through gtmworks's gate: a board Admin invites by email someone outside the Company as a Member or Observer (never Admin, and never someone already of the Company)
promise, which makes a single-use Guest link through gtmworks's invite links; the person signs up by it, lands on the Plan board and is on that board alone, its Plan cards opening at their own address and another board's not (#1644)
promise; the Guest gets the missing page for every other gtmworks page, API route and socket, for the boards' Company and public boards they are not on, and is never offered an Agent; they make no board, nor a copy of the board they are on, which leaves no board, membership or activity entry of theirs (#1768)
promise; a Company Administrator lists the Guests with their boards and removes one, whose held sockets close within five seconds and whose pages, routes and link go missing, and every Guest link still waiting for their email is cancelled with its invitation; someone who was a Guest and becomes a Member is a Guest no longer, and a Guest link claimed while they become one waits for it and is refused; a removal holds the Guest's arrivals and their being added to a board, so no board is added after it reads their boards; a Member removed from the Company and invited back as a Guest is taken off the boards they were on as a Member when they arrive; each step is in the board's activity and the Company's log.
promise: In the browser, in English and in Arabic right to left: an Admin offers the Guest invitation from the Share dialog when the email is no one of the Company, copies the link, the Guest joins by it and works on that board alone, and the Company Administrator removes them from the Guests page.
promise: A Guest's own pages through the frame (#1867): Your cards and Your activity open, of only the boards they are on (a Plan card and activity of a board they left are not shown)
promise, The old Settings address leads them to the board's Home, and neither Home's sidebar nor the account and apps menus offer them gtmworks's Settings, which they have none of (#3420); each tab of theirs opens at its own address and on a reload, and any other address that is not theirs is still the missing page.
runtime: 60 s
also guarded by: plan-board-roles.spec.ts (Members of the Company)
also guarded by, plan-board.spec.ts (the gate)
also guarded by, plan-board-addon.test.mjs (a Guest at the Add-on alone)
decision: new (#1371)
decision, extended (#1768)

## Cases
| `plan-board-guests.spec.ts` "through the gate, a board Admin invites a Guest by email, who lands on that board alone and reaches nothing else of gtmworks; a Company Administrator lists and removes them, and their sockets close within five seconds" | stays | The Guest link, its claim and the Guest's standing are gtmworks's rows in the real database, read by the gate on each request, and the sockets are held by the real server. |
| `plan-board-guests.spec.ts` "an Admin invites a Guest from the Share dialog, who joins and works on that board alone, until a Company Administrator removes them" | stays | The Share dialog, the join page, sign-up and the frame are the browser's, through the gate. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-guests.spec.ts` "an Admin invites a Guest from the Share dialog, who joins and works on that board alone, until a Company Administrator removes them, in Arabic" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-guests.spec.ts` "an Admin invites a Guest from the Share dialog, who joins and works on that board alone, until a Company Administrator removes them" keeps the proof. |
| `plan-board-guests.spec.ts` "a Guest opens Your cards and Your activity through the frame, each of only the boards they are on, the old Settings address leads them Home, and every tab of theirs opens" | stays | The frame's allow-list for a Guest is gtmworks's page, read with the Guest's standing on each request, and the pages it draws are the Add-on's, through the gate. |
