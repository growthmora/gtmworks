file: `components/plus-menu.test.tsx`
promise: The composer's "+" menu (#153): it opens above the composer focused on its first entry and closes again, its label naming only what it holds; "Call an agent" and, with no Company to write in as an Administrator, no "Commands" and no separator before the attach line when nobody is called (#1202)
promise; a pick closes it and puts its text at the caret with the reference's spaces, the field focused; Arrow Down and Up wrap, Home and End, Escape gives the focus back to "+", Tab and a click outside close it; in English and Arabic; an Agent with a long name keeps the full name in its row's accessible name and title, and choosing it types the full handle (#1603).
promise: An Administrator's "Commands" are in components/plus-menu-items.test.tsx.
runtime: 2 s
also guarded by: plus-menu.spec.ts (whom it lists, through the server)
also guarded by; job-commands.test.mjs (the list)
decision: new
decision; extended (#159)
decision; Commands moved to plus-menu-items.test.tsx (#1202)
decision; a long name's title (#1603)
