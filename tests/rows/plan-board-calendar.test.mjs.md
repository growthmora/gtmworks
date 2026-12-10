file: `plan-board-calendar.test.mjs`
promise: A person's calendar link to a Plan board (#1383, spec #1365 story 24) as the Add-on's server answers it, with a store held in the test: the link is its row's id and the install's gate key's mark of it, read in either case; another key's mark, another id under the mark, a mark cut short and a longer path are no link, and the gate passes a visitor for the link's path alone.
promise: Asked through the gate with no person, it answers the board's dated Plan cards and checklist items as iCalendar text (no-store): the board's name as the calendar's, each card and item an event at its due instant in UTC under its own id, a complete card and a ticked item marked ✓, the card's number and list or the item's card as its description, text escaped and every line folded at 75 octets without splitting a character.
promise: A link its store no longer answers (regenerated, switched off, its person no longer reading the board) is the missing page; a mark that is not the key's is the missing page before the store is asked; a request that skips the gate is too.
runtime: 0.1 s
also guarded by: plan-board-templates.spec.ts (the link made, regenerated and switched off through gtmworks's gate on the real database)
decision: new (#1383)
