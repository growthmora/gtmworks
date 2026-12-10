file: `arabic-search.test.mjs`
promise: How the interface's searches read text (#613): case, runs of spaces, Arabic marks and tatweel aside, every hamza seat, alef wasla, alef maqsura and teh marbuta read as the letter most people type; the database's title search (public.search_fold, #673) folds every pair supabase/tests/all_conversations.sql lists the same way.
runtime: 0.1 s
also guarded by: settings-overlay.test.mjs (findSections)
also guarded by, components/settings-apps.test.tsx (the Apps search)
decision: new
