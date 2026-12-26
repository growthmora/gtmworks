file: `lists-at-start.test.mjs`
promise: The web process that holds reads each Agent's list of sessions and their last words from the Engine as it starts, once each, and nothing of a person's from the database (lib/lists-at-start.ts, #4510): the first page then asks the Engine for none of them; a rename made since is drawn; a session the start did not list is asked for, and the rest of that list is then held no longer; a Company whose Engine does not answer is named, so it is asked again, and one a page has read meanwhile is not.
promise; a page process asks the database and the Engine for nothing at its start, and reads the lists once as it takes over, a takeover tried again included; a reader that fails never fails the takeover (#5321).
runtime: 1.5 s
also guarded by: session-list-reads.test.mjs (when a list is read again), conversation-list.spec.ts (a person's lists show their own Conversations)
decision: new (#4510)
