file: `plan-board-comments.spec.ts`
promise: A Plan card's comments, its history and watching (#1376, spec #1365 story 50)
promise, with the Add-on on each lane's database through its own role.
promise: At the Add-on's HTTP interface through gtmworks's gate: a board Member and Admin comment in Markdown, the members they mention (written [@Name](mention:id), as a description writes one) read back with their names, and an Observer and a Company Viewer are refused (403)
promise, an empty or too long comment (its length counted in characters, a full-length one sent as JSON escapes kept) and a mention of someone not on the board refused as invalid (400)
promise, and a comment on no card not found (404)
promise; the author alone edits (edited only when the text changed) and deletes their comment, and an Admin cannot change another's; anyone who may comment reacts with one of a fixed set of emoji, each person once per emoji, and takes it back; a board's read says whether the person watches it and each card, lists the board's members and whether the person may comment; a card's history gives its comments newest first and its other activity apart, each comment and reaction an activity entry; watching a card or a board is each person's own, an Observer's and a Viewer's too, and a card's reminder goes to its members and then its watchers, kept apart (a reader of the reminder is shown themselves among its watchers, no one else)
promise, a watcher who no longer reads the board left out and one who does kept.
promise: The database keeps each Company to its own comments, reactions and watchers (row-level security).
promise: In the browser, in English and in Arabic right to left: a Member writes a comment with the formatting bar (bold) and an @ mention picked from the board's members, which another person on the board sees at once; reacts and sees the other's reaction arrive, replies (the box opens mentioning the author)
promise, edits it (marked edited)
promise, opens Show details to see the card's change made between the comment and the reply shown between them, copies a comment's link (gtmworks's own address) which opens the card scrolled to that comment, deletes it once they confirm, and watches the card (marked on its front) and a list, each kept after a reload and none of them the other person's.
promise: A comment's link opened signed out is at that comment once the person has signed in.
promise: An Observer reads a card's comments, is offered no box to comment in, and watches the card.
promise: Through the gate, a mention of a card or a board is kept as its id alone with no title, written only by someone who reads it, and named only to a reader who reads it; in the browser, in English and in Arabic right to left, a Member picks a card and a board from the @ list of a comment and of a description, each drawn as a link that opens it, and a reader who may not see one reads no title (#2455).
promise: The @ list finds a card by its name however many newer cards hold the words in their text.
promise: Show details reads a card's other activity to the card's making, a page at a time.
runtime: 90 s
also guarded by: plan-board-addon.test.mjs (a comment's Markdown and mentions read, a Viewer's comment writes refused before the board is asked)
decision: new (#1376)
decision, extended (#2455)

## Cases
| `plan-board-comments.spec.ts` "through the gate, comments are written, mentioned, reacted to, edited and deleted by whom the board lets, and watching is each person's own" | stays | The gate passes who the person is and their Role from the real sign-in; the Add-on checks board roles and mentions against its own schema of the real database. |
| `plan-board-comments.spec.ts` "the database keeps each Company to its own comments, reactions and watchers (row-level security)" | stays | Row-level security is the real database's, read through the Add-on's own role. |
| `plan-board-comments.spec.ts` "a card's history gives its comments a page at a time, newest first, with a cursor for the older ones (#1718)" | stays | The cursor is the real database's order at its own precision through the Add-on's store, read back through gtmworks's gate; no unit test holds the gateway route and the store together. |
| `plan-board-comments.spec.ts` "a Member comments, mentions, reacts, replies, edits, deletes and links to a comment, sees the card's details, and watches a card and a list" | stays | Two signed-in people's pages, the comment box's focus and the clipboard are the browser's, and a change reaches the other page on the board's socket through gtmworks's web server; the older comments read a page at a time, a refresh keeps them, and a link to the oldest comment opens the card at it. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-comments.spec.ts` "a Member comments, mentions, reacts, replies, edits, deletes and links to a comment, sees the card's details, and watches a card and a list, in Arabic" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-comments.spec.ts` "a Member comments, mentions, reacts, replies, edits, deletes and links to a comment, sees the card's details, and watches a card and a list" keeps the proof. |
| `plan-board-comments.spec.ts` "an Observer reads a card's comments and watches it, and is offered no box to comment in" | stays | The Observer's board role reaches the page through the gate and the Add-on's read of the real database. |
| `plan-board-comments.spec.ts` "through the gate, a card or board mention is kept with no title, written only by one who reads it, and named only to a reader who reads it (#2455)" | stays | Who reads a board is its members and the Role the gate passes from the real database. |
| `plan-board-comments.spec.ts` "a Member mentions a card and a board in a comment and in a description, each opening it, and a reader who may not see one reads no title (#2455)" | stays | The @ list, a link's press and the frame's navigation are the browser's. |
| `plan-board-comments.spec.ts` "a card's history gives its other activity a page at a time too, to the card's making" | stays | The older entries are the real store's, read by the card's own button. |
