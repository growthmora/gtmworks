file: `composer-mentions.test.mjs`
promise: The "@" or "/" token under the composer's caret (#154): found at the message's start or after a space with the letters typed after it, never inside a word such as an email address, nor once a space follows; Arabic names keep their letters and the query folds only case; picking replaces the token with one space after it and leaves the caret after that space.
runtime: 0.1 s
also guarded by: components/message-box.test.tsx (the list, its keys and the "+" menu)
also guarded by, components/card-sheet.test.tsx (the note field's list)
decision: new
