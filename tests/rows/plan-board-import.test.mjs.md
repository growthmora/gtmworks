file: `plan-board-import.test.mjs`
promise: Bringing a Plan board in from another product's export (#1398, spec #1365 stories 99 to 101)
promise, on a fixture in the export's shape (`tests/fixtures/plan-board-import/lab-board.json`, made-up people, the source's host replaced): the export is read whole, its lists open and archived with their colours and card limits, its open and archived cards in order with their dates, completion, reminder, template mark and cover, its labels with their shades (one with no colour kept light grey and named as changed)
promise, its checklists and items with their people and dates, its comments with their authors and original dates, its people with their role on it (one who left among them)
promise, its Custom Fields of five kinds with a dropdown's coloured options and a card's value of each, a card's location at its point named by its place, the board's Map on for it (#1389)
promise, and its attachments (an uploaded file on the board's own origin to fetch, a link, an upload elsewhere kept as a link)
promise; what does not come in is named with why (a location with no point, stickers, a file elsewhere, a comment on a card the export lacks, the rest of its history, the export's limit of actions).
promise: An export that is no board's is refused; a name too long is cut, a start after the due date dropped, a card of a list the export lacks named, a label it lacks dropped.
promise: Two fields of one kind and name are told apart (named as changed)
promise, fifty fill a board, and a value a field cannot take is named; a person's, option's or attachment's name cut to fit is named as changed; a comment whose author the export names no details for is kept by their id; an omitted card's attachments and values are counted out.
promise: Only an https file of the board's own source at the path its uploads are kept at is fetched, and the key goes only to a host the install lists in `PLAN_BOARD_IMPORT_HOSTS`, exactly and whatever its case (an unlisted host, an unset list or a name under a listed one gets nothing and nothing is asked)
promise; the gate fetches it once with the key in the header the source reads, follows a redirect elsewhere without the key, follows none to plain http or a bare address, refuses a file sent encoded, says why a file did not come in, and keeps no key in what it answers; a key or token is letters, digits and `._~-` alone; a comment copied with a card is one of its comments; every part, reason and failure of a file the report names has its words in both catalogues.
promise: A card takes its first 500 checklists and a checklist its first 200 items, as a person may add them; the rest are said missed (`tooManyChecklists`, `checklistFull`) and counted out (#1664).
promise: A card is added when Trello says it was, the second its id holds, and none for an id that holds no time or one to come (#2940).
runtime: 0.1 s
also guarded by: plan-board-import.spec.ts (the import through the gate, in the browser)
decision: new (#1398)
decision, extended (#1664)
decision, extended (#2940)
