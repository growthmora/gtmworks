file: `plugin-mark-models.test.mjs`
promise: The main Agent's settings tool waits for the models offered while its session's mark still waits for them (#4510), says they could not be read when they never come, and is refused when the mark was taken off meanwhile.
promise: The models offered are given only to the very mark that waits for them: a late list neither brings back a mark taken off nor lands on a later message's.
runtime: 0.2 s
also guarded by: conversation-admin-marks.test.mjs (the message goes first, and the mark is given its models after)
decision: new (#4510)
