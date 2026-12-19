file: `plan-board-around-look.spec.ts`
promise: The Plan board's pages around the board in the new look (#3704, spec #3698), through the gate in the browser: the boards home's one head row with Create board and Create board with AI, its navigation's groups, and the Company's boards searched and sorted; the ten templates built into gtmworks; Copy board's Keep templates, a label with no colour, Custom Fields' Suggested fields, a used Power-Up turned off only once its Admin says yes; the workspace export with its attachments as a ZIP; the home on a phone with no page wider than the screen; Company-wide AI off and Show suggested actions off.
runtime: 40 s
also guarded by: plan-board-export-archive.test.mjs (the ZIP's entries and the gate's reading of the stored files)
decision: new (#3704)

## Cases
| `plan-board-around-look.spec.ts` "the boards home in the new look: one head row, the navigation's groups, and the Company's boards searched and sorted (#3704)" | stays | New (#3704): the home inside gtmworks's frame, its head row and navigation found by role and name, and the search and sort the page does in the browser. |
| `plan-board-around-look.spec.ts` "Group A on a board: Keep templates, a label with no colour, Suggested fields, a used Power-Up turned off once its Admin says yes (#3704)" | stays | New (#3704): the board menu's panels and the Power-Ups directory in the browser, and the copy, label, field and Power-Up written through the gate to the real database. |
| `plan-board-around-look.spec.ts` "the workspace export with its attachments is a ZIP of the Company's JSON and its stored files (#3704)" | stays | New (#3704): the gate writes the archive from the Company's storage, which only the real web server and its bucket hold. |
| `plan-board-around-look.spec.ts` "the boards home on a phone: the head row, the navigation as a strip, no page wider than the screen (#3704)" | stays | New (#3704): the phone's layout of the home inside gtmworks's frame, measured in the browser. |
| `plan-board-around-look.spec.ts` "Company-wide AI off offers no board by AI and refuses an act; Show suggested actions off hides Automation's Suggestions (#3704)" | stays | New (#3704): the Company's AI switch read by the real gate from the database, the Add-on's refusal, and the person's own choice reaching the framed page as it loads. |
