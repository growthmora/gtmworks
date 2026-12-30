file: `arabic-search.test.mjs`
promise: How the interface's searches read text (#613): case, runs of spaces, Arabic marks and tatweel aside, every hamza seat, alef wasla, alef maqsura and teh marbuta read as the letter most people type; the database's title search (public.search_fold, #673) folds every pair supabase/tests/all_conversations.sql lists the same way.
promise: An Arabic word is found with or without its article and whatever is joined to its front, a name in Abd apart or joined, the digits of either keyboard, and several words in any order; the start of a word is never letters inside another, and the interface may read more as one than the database, never fewer.
promise: Names are ordered as they are read, so one spelling of a name stands with another, in the app and on the Plan board.
runtime: 0.1 s
also guarded by: settings-page.test.mjs (findSections)
also guarded by, components/settings-apps.test.tsx (the Apps search)
decision: new
