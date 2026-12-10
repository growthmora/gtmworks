file: `company-knowledge.test.mjs`
promise: The Company knowledge has five parts in one order, the same in the app and the database; a part's text reads as paragraphs and bullets; the 20,000 limit the editor counts against is the one the database refuses at, a page is counted as the database counts it, and a long run of spaces costs one pass.
promise: (#27, #1927)
promise: Enter on a "•" line starts the next "• " line, and on a line of only the bullet it ends the list, wherever the caret stands; any other line is the browser's own Enter (#2069).
promise: The pages that hold text are the pages a reply was given, in the pages' order (#2064).
runtime: 0.1 s
also guarded by: —
decision: new
