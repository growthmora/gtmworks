file: `library-tasks.test.mjs`
promise: The Library's Task files (#2786) are the files an Agent made on the Cards the reader sees, read from the Engine each time with their Agent, Card, board and time: a person's own attachment, a tag outside the Agent's folders and a Card of an Agent hidden from the reader are not listed (the hidden Card not even read), a Card with no Agent follows the reader's Role as the board does (#912), Waiting on you is the Task's own state for that reader, and a board the Engine cannot read leaves its files out and says so.
runtime: 0.3 s
also guarded by: library.spec.ts (the page in a browser)
also guarded by, company-card-files.test.mjs (the Card's own files, read the same way)
decision: new (#2786)
