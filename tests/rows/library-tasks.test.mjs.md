file: `library-tasks.test.mjs`
promise: The Library's Task files are the files an Agent made on the Cards the reader sees, read from the Engine each time with their Agent, Card, board and time (#2786).
promise: A person's own attachment, a tag outside the Agent's folders and a Card of an Agent hidden from the reader are not listed, the hidden Card not even read (#2786).
promise: A Card with no Agent follows the reader's Role as the board does (#912, #2786).
promise: A file of the Company's shared folder an Agent handed in is listed, another Company's is not (#5772).
promise: Waiting on you is the Task's own state for that reader (#2786).
promise: A board the Engine cannot read leaves its files out and says so (#2786).
promise: A Task given to an Agent hidden from the reader between the board's read and the Task's is not listed (#2786).
promise: A Task the board showed with an Agent that has none by the Task's read is listed only for a reader whose Role sees a Card with no Agent (#2786).
promise: A board larger than any other Engine answer keeps every file; an answer with the archive that cannot be read keeps the live files and says some may be missing (#3189).
runtime: 0.3 s
also guarded by: library.spec.ts (the page in a browser)
also guarded by, company-card-files.test.mjs (the Card's own files, read the same way)
decision: new (#2786)
