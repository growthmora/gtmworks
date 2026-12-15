file: `plan-board-addon.test.mjs`
promise: The Plan board Add-on as a running program (#1366, ADR 0045): it refuses to start without the install's gate key (the one place that key is required, as compose reads it as optional) or without its own database's address; a Member sees their Company's boards and no other Company's, and a Member who may write makes one by its name, an empty name refused (#1367)
promise; through the gate (its key and who the person is) it serves its page in the person's language and direction under the gate's address, its API route answers who the gate said they are, and its socket opens with a correct handshake; a board's socket opens for a board of the person's Company alone, says hello with how often it beats, then sends each change its store hands it, in order, telling whether it came from the socket's own page (and no page's name) and with the neighbours the store spread out, closes when the store says a change may have been missed (a commit whose answer was lost)
promise, and watches the board no more once closed (#1369)
promise, and opens for a person who reads the board alone (a visitor gets none)
promise, tells a board's links and requests to join to its Admins alone and closes once a change may narrow who reads the board (#1370)
promise; and a socket that sends a frame larger than it keeps is closed as too big (1009)
promise, a ping whose head comes split is answered with a pong and a close with a close, its frame reader, fed exact reads, takes a frame of the largest size whose last bytes come with a ping, keeps no more than one such frame between reads, reads a head that comes a byte at a time, and refuses a larger frame as soon as its length is read, and its side of a socket closes when gtmworks's side ends; anything that skips the gate (no key, another key, no person, a Role that is none, an address outside a Company) gets the missing page on a page, an API route, a file and a socket; its two catalogues hold the same strings and every string its program and page script name, and a Viewer's write to the board's API is refused (403) before the board is asked and a board's page carries the board its script draws (#1368)
promise; and its look is gtmworks's DESIGN.md values as scripts/plan-board-tokens.mjs writes them; a Company Administrator is told they are Admin of a board, and a visitor the gate passes with no person reads a public board's page and its read and gets the missing page for any other board, every other page and API route, every write and the socket, a visitor's standing with a person or a person's without one being refused (#1370).
promise: A Viewer's every write of the open card (members, labels, a board's labels) is refused before the board is asked; a repeating Plan card's next due date keeps the time of day on the wall clock of the zone it was set in, a day, a week, a month or a year on, across a change of summer time, a month without the day ending on its last day, a wall time read twice being the first of the two east of UTC as well as west; and each of a label's thirty colours carries its name at AA contrast (#1372).
promise: A Viewer's every write of a card's checklists and their items is refused before the board is asked (#1374)
promise; a Plan card's image is a PNG, JPEG, GIF or WebP by its own bytes, and an SVG, a WAVE or a cut-off JPEG is none (#1373)
promise; every kind of a board's activity is the list its database checks, with a sentence in both catalogues for each, and each value of every board setting has its words; who may comment and who may add members follow the board's settings for every role, a closed board allowing neither (#1381).
promise: The turn-on of the Plan board the gate names (x-gtmworks-on-since) is read from its header as written, none when the gate names none, and a malformed one is no gate's request; the store is asked with that turn-on, unchanged, or none (#1628)
promise; a page, a read or a board with no name whose boards the store refuses as missing (the Plan board turned off meanwhile) is the missing page, not a failure.
promise: A Guest, passed by the gate with the standing guest (#1371)
promise, is put on their boards before anything is answered them, is offered and given no board to make, and gets the missing page for the Guests page, which a Company Administrator alone opens from the boards' page, sees each Guest with their boards and role, and removes one by its form.
promise: A Viewer's comment writes (a comment, its edit, delete and reactions) are refused before the board is asked, watching a card being their own; a comment's mentions, written as a description writes one, are read each once in order and read by the page's Markdown reader as a description's, and its reactions are the fixed set the database checks; a comment box writes each mention as the person's name and keeps it as a mention of them, two people of one name each their own; the comment and card-watch kinds of the activity have their sentences (#1376).
promise: The card's actions (#1379): a Viewer's every write of them is refused before the board is asked; the QR code of a card's link has the finder, timing and format patterns the standard puts where it puts them, is the same symbol as the one an independent decoder read, and a text too long for it is refused; a card's email-to-card address is offered only once the install receives email, and only to a person who may change the card; the socket tells the page a mirrored card changed, and the page is served the QR code's script; the address is the store's to grant, by the person's role on the card's board.
promise: A visitor of a public board is served every stylesheet and script its page links and every module those read in turn, its areas through `page/areas.js` (#1829)
promise; a top-level name of the page's files' shape that is no file of `public/` (`/pages.mjs`, `/contract.mjs`) is the missing page to a visitor and a Member alike.
promise: A page opened cold links one stylesheet, the files it linked one by one joined in their order (the split screen's and the bell's look in it as the page shows them), and names in its head every module its scripts import, each once, leaving a module imported only when needed (#2801).
promise; a file under an assets name the Add-on does not have, an old page's or one no page links, is the missing page at once and runs nothing else of the Add-on, as the gate may pass it on a kept admission (#2801).
promise: The report queue stands when the Automation feedback beside it cannot be read, and its section says so in English and in Arabic (#2692).
promise: Every answer, a page, an API route, a file and the missing page, refuses to be framed by another site (#1954).
promise: A Guest who reads a board, and a Company Viewer, are refused its copy before the board is read, and a Member of the Company's copy is made with its maker its Admin, its uploaded background a file of the copy's own waiting for the worker, copied from the source's file (#1768, #1774).
promise: A hidden mirror names no card in the board read, a card's own read or its `card.created` entry, and making a board private wakes the boards holding its mirrors with a read (#1688).
promise: Create new board offers library photos only while the install's photo key is set and only to whoever makes boards, and Create Workspace only to the install owner (#2458).
promise: A board's socket says in its hello the board's newest change once it watched it (#3081).
promise: Both of a person's socket hellos, the board's and /live's, say the Add-on's version (#3074).
promise: A new board asked with a visibility other than the form's three, from a template, a built-in one or none, is refused 400 and said, never answered 503 (#3213).
promise: The Add-on says the contract it was built with, the sha256 of `contract.mjs`, at `/contract` to the gate's key alone, and the missing page to no key or another (#3429).
runtime: 0.5 s
also guarded by: plan-board.spec.ts (through gtmworks's gate)
decision: new (#1366)
decision, extended (#1367, #1368, #1369, #1370, #1371, #1372, #1373, #1374, #1376, #1379, #1381, #1628, #1829, #1954, #1768, #1688, #1774)
decision, extended (#2458)
decision, extended (#2801)
decision, extended (#2692)
decision, extended (#3081)
decision, extended (#3074)
decision, extended (#3213)
decision, extended (#3429)
