file: `plan-board-card-actions.spec.ts`
promise: The open Plan card's actions menu (#1379, spec #1365 stories 53 to 56)
promise, with the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise: At the Add-on's HTTP interface through gtmworks's gate: a card is moved to another board the person may change, at the position chosen, keeping its dates and votes, its labels taking the ones of their name and colour there and its members who read that board, with an activity entry on both boards, and takes the next number of the board it lands on; it is copied with the parts chosen (checklists with each item ticked or not as it is (#1374), labels, members, attachments with each file its own stored copy, comments written by the copier and naming their original author, stickers, #1788) and its dates as they are, with a new name, to its board or another, a copy keeping nothing not chosen and a colour cover whatever else it keeps; it is made a template, and a card made from it is none; refused: a board the person does not read or only observes, a list of another board or an archived one, a part not offered, no name.
promise: A mirror shows its card's name, number, labels, due date and board, live, to whoever reads that card's board, and only that it is hidden to anybody else; its card.created entry names no card, an entry an earlier install wrote with the card's id is read without it, and a member made on the card's board sees it live while one taken off loses it live (#1688)
promise; it changes nothing of the card (its name, dates, members, labels, template, votes refused)
promise, and goes when the card is deleted.
promise: A card is archived and sent back, deleted only from the archive, another card merged into it (members, labels and votes joined, dates kept if it has none, the other archived)
promise, each an activity entry; a vote is given and taken back once each by a board's Members, refused to a Viewer and when the board has Voting off; its JSON export holds its fields, board, list, labels, members and activity for whoever reads its board, with no email-to-card address while the install receives none.
promise: In the browser, in English and in Arabic right to left: from an open card a Member votes, makes it a template and a card from it, copies it to another board, mirrors it there (the mirror updated live on another page when the card is renamed, hidden to the manager who cannot see the board, its front opening the card it shows)
promise, shares it (its link, a QR code of it, its number, its JSON download and its print, which shows the card alone)
promise, merges another card into it, moves another to the other board at a chosen place, archives it, sends it back from the archived note, archives it again and deletes it after confirming, and opens an archived card from Archived items; an archived card offers nothing that changes it but Send to board and Delete, and a card just added from the composer opens with its actions.
promise: A visitor to a public board opens a Plan card and is offered no Share.
promise: A Company Member who reads the board but is not on it is refused a vote (voteRefused) while the board lets only its members vote (#2449).
runtime: 120 s
also guarded by: plan-board-addon.test.mjs (the QR code, the email address and the socket's mirror message, with no database)
also guarded by, plan-board-board.spec.ts (the open card's fields)
decision: new (#1379)
decision, extended (#1688)
decision, extended (#2449)


## Cases
| `plan-board-card-actions.spec.ts` "through the gate, a Plan card is moved to another board, copied with the parts chosen, made a template, and its number follows the board it is on (#1379)" | stays | The boards a person may change come from the gate's read of the real database, and a card's number, labels and members follow it there in the Add-on's own schema with its own role. |
| `plan-board-card-actions.spec.ts` "through the gate, a copy keeps its attachments and cover, its stickers, its comments and its dates, and its files outlive the source (#1788)" | stays | A copied file's own bytes in the install's storage and being read from its source until written, the worker's delete of the source's alone, a comment written by the copier in its source's order, a name-only imported author and an Agent's name kept, and a copy of a copy naming the writer it first named are the real database's and worker's. |
| `plan-board-card-actions.spec.ts` "through the gate, a mirror shows its card live to whoever reads the card's board and to nobody else, and changes nothing of it (#1379)" | stays | Who reads a board is its members and the Role the gate passes from the real database; the mirror's cascade is the real database's foreign key. |
| `plan-board-card-actions.spec.ts` "through the gate, a Plan card is archived, sent back and deleted from the archive, another merged into it, voted on, and exported (#1379)" | stays | Merging and deleting run in the Add-on's transactions on the real database; a Viewer's Role comes through the gate. |
| `plan-board-card-actions.spec.ts` "a Member moves, copies, mirrors, templates, shares, merges, votes on, archives and deletes a Plan card from its actions menu, in English (#1379)" | stays | Popovers, focus, a download, print media and a second page receiving a live change are the browser's. |
| `plan-board-card-actions.spec.ts` "a Member moves, copies, mirrors, templates, shares, merges, votes on, archives and deletes a Plan card from its actions menu, in Arabic (#1379)" | stays | As above, right to left. |
| `plan-board-card-actions.spec.ts` "a copy whose answer was lost and is sent again from the same form with its key makes one card (#1814)" | stays | A dropped answer is the browser's route aborting after the store answered; one copy and one activity entry are read from the real database. |
| `plan-board-card-actions.spec.ts` "a visitor to a public board opens a Plan card and is offered no Share, whose routes are not a visitor's (#1379)" | stays | A visitor is the gate's answer for someone signed out, and a public board is the real database's. |
