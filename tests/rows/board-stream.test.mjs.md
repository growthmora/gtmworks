file: `board-stream.test.mjs`
promise: An open board's live changes on gtmworks's own web server, against the fake Engine (spec #831, #840, ADR 0060): a Card moved or commented on the Engine reaches every open board of the Company within a second, through one stream of the Engine's opened with a one-use ticket and ended with the last board, one stream for each Company's chosen board (#2162)
promise, and the browser is told only which Cards changed, never a payload, a profile, the ticket, the key or the address; a board of Company A is never sent a change of Company B's Engine; with the Engine's stream cut an open board is told it is down and, when it returns, that it is followed again; a person whose membership ended is closed (4404) before the next change reaches them, and one whose session ran out (4401) on the periodic check
promise: Every board a Company has is live, however many it has; a made-up board past the few followed unasked is told it is down, and no stream of the Engine's is held for it.
runtime: 4 s
also guarded by: board-live.spec.ts (the live board through the app and the database)
decision: new
