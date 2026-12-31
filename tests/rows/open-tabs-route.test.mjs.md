file: `open-tabs-route.test.mjs`
promise: A device's tabs are kept over the list it last read, and over any other it is answered with what is kept, with nothing written (#5795).
promise: Only addresses a tab has are kept: a title, a tab with one, any other page and more than 50 are refused (#5795).
promise: One signed out, a page drawn for another person, one of another Company and a failed read keep nothing, each told apart (#5795).
runtime: 0.3 s
also guarded by: chat-tabs-devices.spec.ts (the whole app)
also guarded by, supabase/tests/open_tabs.sql (the function that keeps each Member's own row)
decision: new (#5795)
