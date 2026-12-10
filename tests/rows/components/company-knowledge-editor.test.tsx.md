file: `components/company-knowledge-editor.test.tsx`
promise: The Company knowledge editor when someone else saved the same part while it was open (#1359): a save the server refuses as changed keeps the person's words in the field with the one line that says so and no toast, reads the page again and shows it under the field, and the next save is made over that text; a read again that fails leaves the open editor with the words, shows no page as the page now and keeps saving over the text it opened, a read that landed while the refused save was on its way is not taken as the page now, the page taken as opened stays under the field when a later read fails, and a page not read on this visit offers no Edit.
promise: An unsaved page is kept in the person's own browser for its Company and part and comes back with its editor open after a reload or Back, over the page it opened on, while an editor opened and unchanged keeps nothing, a cleared page comes back open and empty, saving or cancelling clears it, and the same part in another Company shows nothing of it (#1746)
promise; a save refused because all the pages together are too long says so, keeps the words and is not taken as landed (#1925).
promise: The page's count under the box follows the typing, counts the trimmed text, takes the danger colour past the 20,000 the server refuses at, and Save still answers the limit.
promise: (#1927)
promise: Enter on a "•" line starts the next "• " line, in the middle of a line and in Arabic too, Enter on the empty bullet ends the list, and every other Enter is a plain line break with the browser's own undo (#2069).
runtime: 2 s
also guarded by: company-knowledge-skill.test.mjs (the server's refusal)
also guarded by, company-knowledge.test.mjs (the limit matches the migration)
decision: new (#1359)
decision; extended (#1746, #1927, #2069)
