file: `numbers-board.spec.ts`
promise: The Numbers page reads the Company's Engine board on the fake Engine (#3284): "Waiting for your approval" lists a blocked Card that waits on the reader, opening over Waiting on you, and counts as the sidebar's pill counts; "What the agents did this week" lists the Tasks an Agent finished or stopped on that week, each opening its Card, and with none says no Agent finished or stopped one; at 390 the By channel empty state and its button lie inside their panel.
runtime: 40 s
also guarded by: numbers.test.mjs (which Tasks are the agents' week, newest first)
also guarded by, numbers.spec.ts (the reader's own waiting rows and their count)
decision: new (#3284)

## Cases

| `numbers-board.spec.ts` "with no Task an Agent finished or stopped on, the agents' week says so" | stays | Added with #3284. The empty text, drawn only once the board's first read has answered, which only the app with the fake Engine reads. |
| `numbers-board.spec.ts` "a Task an Agent finished two days ago and one it stopped on are its week, and the stopped one waits on the reader, counted as the sidebar counts it" | stays | Added with #3284. The board read in the browser, shared by the sidebar's pill and both panels: the week's lines and their links, the waiting Card's row and the count that matches the pill, and the Card's window opened from its line. |
| `numbers-board.spec.ts` "at 390 the By channel empty state and its button lie inside their panel" | stays | Added with #3284 (Class B). Only a real browser lays the page out at 390. |
