file: `numbers-board.spec.ts`
promise: The Numbers page reads every board of the Company's Engine on the fake Engine (#3284, #3338): "Waiting for your approval" lists a blocked Card that waits on the reader, opening over Waiting on you on its own board, and counts as the sidebar's pill counts; "What the agents did this week" lists the Tasks an Agent finished or stopped on that week on every board, each naming its board and opening its Card on it, and with none says no Agent finished or stopped one; a Task the Engine finished this week and a person has since archived is still the agents' week, its line opening the archived Card (#3339); a board never read says so in both panels and claims nothing; at 390 the By channel empty state and its button lie inside their panel.
runtime: 40 s
also guarded by: numbers.test.mjs (which Tasks are the agents' week, newest first)
also guarded by, numbers.spec.ts (the reader's own waiting rows and their count)
decision: new (#3284)
decision, extended (#3339)

## Cases

| `numbers-board.spec.ts` "with no Task an Agent finished or stopped on, the agents' week says so" | stays | Added with #3284. The empty text, drawn only once the board's first read has answered, which only the app with the fake Engine reads. |
| `numbers-board.spec.ts` "a Task an Agent finished two days ago and one it stopped on are its week, and the stopped one waits on the reader, counted as the sidebar counts it" | stays | Added with #3284; the hrefs and the board each Card opens on in #3338. The read of every board in the browser, shared by the sidebar's pill and both panels: the week's lines and their links, the waiting Card's row and the count that matches the pill, and the Card's window opened from its line. |
| `numbers-board.spec.ts` "at 390 the empty state in the charts' place and its button lie inside the page" | stays | Added with #3284 (Class B). Only a real browser lays the page out at 390. |
| `numbers-board.spec.ts` "a board never read says so in both panels, and neither claims nothing is there" | stays | Added with #3284 (review). The Engine refusing the board read, which only the app with the fake Engine shows: both panels say the board could not be read, and neither shows an empty state it does not know. |
| `numbers-board.spec.ts` "a Task finished this week and archived since is still the agents' week" | stays | Added with #3339. A finished Task on the Engine's archived list, which only the app with the fake Engine produces, still drawn in the week and opening its archived Card. |
| `numbers-board.spec.ts` "back from a Task opened in the agents' week returns to the week, not the page head" | stays | Added with #3384. Only a real browser at 390 lays out the page's own scroller, opens the Task's Card on another page and goes back through its history, which is where the place is kept and restored. |
| `numbers-board.spec.ts` "an Administrator picks the ad accounts and reads the spend; a Manager reads it, and a Contributor and a Viewer are drawn no money" | stays | Added with #4198. The page, its routes, the Role read from the database and the Engine's answer together: only the whole app says that a Contributor's and a Viewer's page and their own session's request get no money. |
