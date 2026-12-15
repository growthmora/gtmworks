file: `components/update-progress.test.tsx`
promise: An update's progress drawn in the updates window the sidebar item opens (#3098, #3409): a confirmed request is followed there waiting for the server with one request while the item says it waits and a toast says it started, the host's stages show with a measured bar or one with no percentage, a lost read shows reconnecting and keeps the last state, an earlier attempt's result is kept out, the end shows in the window and as a toast and, once seen, leaves no item, a failure keeps its dot until the window was opened and says where it stopped, why, how the previous version was left and what to do (an unfinished update finishes itself, #3411), an older host's update reads without steps, in English and Arabic, and nobody else sees anything.
runtime: 32 s
also guarded by: update-progress.test.mjs (its rules)
decision: new
