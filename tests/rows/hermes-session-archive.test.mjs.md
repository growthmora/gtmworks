file: `hermes-session-archive.test.mjs`
promise: An archived Conversation's session is marked archived on the fake Engine server as the pinned release's API listener takes it (#674): the archived flag alone, on the Agent's profile with its key, and unmarked on restore; a session the profile does not keep is missing, a name that is no session id is never sent, a refused key is refused, and an Engine that is down or busy is unreachable.
runtime: 0.1 s
also guarded by: conversation-archive.spec.ts (the mark reaches the Engine from the running app)
decision: new
