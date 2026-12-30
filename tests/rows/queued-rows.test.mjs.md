file: `queued-rows.test.mjs`
promise: A message the Engine queued is in its session at once as a marked row before the running Turn's later rows (#5168): every read puts it after the reply in progress, once, marked as waiting, never splits that Turn's Steps and never takes it for the message the Turn answers, with older pages counted by the Engine's own rows; it is drawn with the names of the files it carries and without the block of their copies.
runtime: 0.4 s
also guarded by: conversation-steer-files.spec.ts (the same message on two pages, before and after a reload)
decision: new (#5168)
