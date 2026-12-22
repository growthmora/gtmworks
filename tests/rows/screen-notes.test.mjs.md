file: `screen-notes.test.mjs`
promise: The Screen notes helpers keep a page path without its Company slug, accept only a PNG, JPEG or WebP data URL of at most 2 MB in its Company and person folders, and the worker drops a picture thirty days after its note is live or closed, its words kept, and removes every picture on the drop list (#4104).
runtime: 0.1 s
also guarded by: supabase/tests/screen_notes.sql (the table's policies and state changes)
decision: new (#4104)
