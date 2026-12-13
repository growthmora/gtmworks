file: `plan-board-templates.spec.ts`
promise: Board templates, board collections and the calendar link (#1383, spec #1365 stories 13, 23 and 24)
promise, with the Add-on on each lane's database through its own role.
promise: At the Add-on's HTTP interface through gtmworks's gate: a board made a template by its Admin alone (a Member, a Viewer and a value not true or false refused)
promise, an activity entry once, and listed so; a board made from it by a Member of the Company who reads it, by the name and visibility given, with the template's description, settings and labels, its open lists in order and, unless left out, their open cards with their labels and checklists (each item ticked or not)
promise, and nobody's name, no dates and nothing archived; no template itself, its maker its only member and Admin, its first entry naming the template; refused to a Viewer, without a name, with a visibility or cards not offered, from a board that is no template, and to who does not read a private template (missing, out of their gallery, and the boards page's form refused)
promise; the boards page's gallery lists the template, makes a board from it, and leaves it out of the boards; turned back, it is out of the gallery and no board is made from it.
promise: A board an Administrator asked to delete is neither copied nor made a board from (409 erasing)
promise, and no board is left behind.
promise: Collections: made by a Member with their spaces folded (a Viewer refused, a name empty or past 100 characters refused)
promise, a board put in one and taken out (one the person does not read missing to them, a Viewer refused)
promise, each person listing the boards in it that they read, the boards page filtered by one showing its boards alone, renamed and deleted from the API and the boards page's forms, a board staying when its collection is deleted.
promise: The calendar link: none until made, none to make for a board the person does not read; made, it serves with no sign-in, through the gate, the board's open dated cards and their dated checklist items as iCalendar and nothing of another board, an undated or an archived card; each person's is their own; a mark not the key's is missing; regenerated, the old link is missing at once and the new one serves; switched off, missing at once; its person taken off the private board, missing at once, and theirs still to switch off; a Company Viewer has their own.
promise: In the browser, in English and in Arabic right to left: an Admin makes a board a template from the board menu, and a Member who has it open sees its banner come; the Member makes a board from it from the banner and lands on it, and another from the boards page's gallery; makes a collection on the boards page, puts a board in it from the board menu, and filters the boards page by it; the Admin makes the board's calendar link, a calendar with no sign-in reads its dated card, regenerates it (the old link missing at once) and switches it off (missing at once)
promise, and turns the template back into a board.
promise: The gallery's Marketing category offers every Company the built-in Campaign plan, in no other category, and a Member makes a board from it as from the Company's own template: by the name given, its maker its Admin, with the plan's seven lists in order in the maker's language and no cards, its first entry naming the template; in English and Arabic (#3074).
runtime: 90 s
also guarded by: plan-board-calendar.test.mjs (the link's mark and its iCalendar text)
also guarded by, plan-board-board-menu.spec.ts (copying a board)
decision: new (#1383)
decision, extended (#3074)

## Cases
| `plan-board-templates.spec.ts` "through the gate, a board is made a template by its Admin, boards are made from it without anyone's name or dates, and the gallery lists the Company's templates" | stays | The copy is statements on the real schema, under its policies and the board's lock, and who reads a private template is the gate's read of the real database. |
| `plan-board-templates.spec.ts` "through the gate, the Company's Members make, rename and delete collections, put boards they read in one, and filter the boards page by it" | stays | Each person's standing reaches the Add-on through gtmworks's gate, and the collection's boards are filtered by who reads them in the real database. |
| `plan-board-templates.spec.ts` "through the gate, a person's calendar link serves that board's dated cards and items with no sign-in, and stops at once when regenerated, switched off or no longer theirs to read" | stays | A calendar asks with no session: only gtmworks's gate decides it is a visitor's read and passes it on, and who reads the board is the real database's. |
| `plan-board-templates.spec.ts` "through the gate, a board an Administrator asked to delete is neither copied nor made a board from as a template" | stays | The erasure's cutoff and the Add-on's own erasure worker are the real database's, held by a real lock. |
| `plan-board-templates.spec.ts` "an Admin makes a board a template, a Member makes boards from it, groups them in a collection and filters by it, and takes the board's calendar link, in English (#1383)" | stays | The banner arriving on another person's open board is the live socket's, and the link the page shows is the browser's own address. |
| `plan-board-templates.spec.ts` "an Admin makes a board a template, a Member makes boards from it, groups them in a collection and filters by it, and takes the board's calendar link, in Arabic (#1383)" | stays | As above, right to left. |
| `plan-board-templates.spec.ts` "the gallery's Marketing category offers every Company the built-in Campaign plan, and a Member makes a board from it with its lists in their language, in English (#3074)" | stays | The gallery's form, the board made under the real schema and its policies, and the page that opens are the running stack's. |
| `plan-board-templates.spec.ts` "the gallery's Marketing category offers every Company the built-in Campaign plan, and a Member makes a board from it with its lists in their language, in Arabic (#3074)" | stays | As above, right to left, the lists in Arabic. |
