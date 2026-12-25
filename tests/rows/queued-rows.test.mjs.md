file: `queued-rows.test.mjs`
promise: A message the Engine queued is in its session at once as a marked row before the running Turn's later rows (#5168): every read puts it after the reply in progress, once, marked as waiting, never splits that Turn's Steps and never takes it for the message the Turn answers, with older pages counted by the Engine's own rows; it is drawn with the names of the files it carries and without the block of their copies.
promise: Messages the Engine joined into one row are drawn with every one's words, files and links and no reference line, waiting and once their Turn begins, each file with the path of its own message's copies; a reference line a person typed inside one message stays their words (#5190).
runtime: 0.6 s
also guarded by: conversation-steer-files.spec.ts (the same message on two pages, before and after a reload)
decision: new (#5168)
decision, extended (#5190)
