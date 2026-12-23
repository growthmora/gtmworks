file: `components/labels-unread.test.tsx`
promise: Labels that could not be read say so with Try again, are read again by themselves, and hide no Conversation of a list filtered or grouped by them; a label whose answer was lost is there once; a new name that did not save stays in its field (#4231).
runtime: 5 s
also guarded by: components/sidebar-labels.test.tsx (the acts that answer)
decision: new (#4231)
