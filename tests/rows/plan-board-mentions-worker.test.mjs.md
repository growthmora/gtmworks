file: `plan-board-mentions-worker.test.mjs`
promise: The worker's pass over the Agents mentioned on Plan cards (#1384, `lib/plan-board-mentions.mjs`)
promise, with its database and the Engine stood in: one mention starts one Run on the Agent's profile in a session named for the mention, after the grant's hash and the words it is asked are kept, whether it may still start is read again, and the grant handed to the plugin; a start tried again sends the words it sent first; a pass reads every open mention a page at a time; a started Run is followed until it ends, then the mention is closed and the grant taken back, a paused Run as failed; a mention no longer allowed is closed as refused, its grant taken back once handed over; and the tools' route reads a grant from its header alone and knows the three tools' paths and nothing else.
runtime: 0.2 s
also guarded by: plan-board-agent-mentions.spec.ts (the real worker and Engine stand-in)
decision: new (#1384)
