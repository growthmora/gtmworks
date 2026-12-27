file: `components/print.test.tsx`
promise: A chat printed holds every message, dark on white, and none of the side panel or the message box; a Task open over its board prints alone, with its description and every comment, and a file open large prints alone (#5419).
promise: Printing the app's page makes the Plan board's frame as tall as an open card prints, or one sheet of a board, and puts it back after; Ctrl+P prints the Plan board's own page (#5419).
runtime: 3 s
also guarded by: print-sheet.test.mjs (the sheet is for paper only)
decision: new (#5419)
