file: `addons.spec.ts`
promise: Settings → Add-ons (#1367, spec #1365, ADR 0045): on an install that already runs the Plan board, an Administrator's Install turns it on for their Company at once with no pull, its navigation entry appears and the Activity log says so; Remove turns it off and keeps every board (entry, page and open socket go within five seconds, and installing again shows the boards as they were)
promise; deleting the Company's Plan board data is its own act, its button off until the Company's name is typed, recorded for the Add-on, which deletes its own rows within a few seconds while the page reads it again, written in the Activity log, and another Company's boards stay; a first install on a server is a request a stand-in for the updater carries out while the page follows requested, working and done, and after a failure Try again asks the updater again (#4535); only an Administrator sees the page, and the entry shows only for a Company the Add-on is on for; in Arabic the page reads right to left; a socket asked for while it is off is refused; while it is off for a Company the Add-on's own poll records no reminder of a card already due, and turned on again the same call records it (#1798).
promise: Deleting the data also deletes the people's own colour-blind choices on that Company's boards made before the request, while a choice and a board made after it stay, and a board made by any means lists its Company for the reminders' loop (#1372).
runtime: 45 s
also guarded by: addons.test.mjs (the catalogue and log lines)
also guarded by, supabase/tests/addons.sql (the functions)
also guarded by, get-updater.test.mjs (the updater's step)
also guarded by, plan-board-turn-off.test.mjs (the poll's query)
also guarded by, the install proof's backup and proxy areas (scripts/check-install-plan-board.mjs)
decision: new (#1367)

## Cases
| `addons.spec.ts` "on an install that already runs it, an Administrator installs the Plan board for their Company at once, with no pull, and it appears in the navigation" | stays | The page's action, the database function and the Shell's navigation drawn again are three parts joined only in the running app. |
| `addons.spec.ts` "removing it turns it off for the Company and keeps every board: its entry, its page and its open socket go, and installing again shows them as they were" | stays | The gate's recheck of an open socket against the database, and the Add-on's boards in its own schema, show only with the web server, the Add-on and the database running. |
| `addons.spec.ts` "deleting the Company's Plan board data is its own act, confirmed with the Company's name typed again, and written in the Activity log" | stays | The typed confirmation is the browser's form; gtmworks records the deletion and the Add-on, as its own role, deletes its rows: only both running show it. |
| `addons.spec.ts` "the first install on a server is a request the updater carries out, and the page follows it until it is ready; after a start that failed, Try again asks the updater again" | stays | The page reading the updater's progress again while it works is the browser's timer against the real database row. |
| `addons.spec.ts` "only an Administrator sees the Add-ons page, and the Plan board's entry shows only for a Company it is on for" | stays | Who sees the section and the entry is the Shell's server render for each signed-in Role. |
| `addons.spec.ts` "in Arabic the Add-ons page reads right to left in Egyptian Arabic" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `addons.spec.ts` "a socket asked for while the Add-on is off for the Company is refused" | stays | The web server's upgrade path reads the database before it opens a socket. |
| `addons.spec.ts` "the Add-on's own reminder poll records nothing for a Company the Plan board is off for, and records it once on" | stays | The Add-on's store runs as its own role against the real database; only the real SQL shows the Company's turn-off skipping its due card. |
