file: `plugin-handed.test.mjs`
promise: As a chat's turn starts, the Agent is told which files its last reply named that could not be handed over (gone, over 25 MB, outside its folders), in a private Conversation and a Team chat alike; a file that arrived, code, an older reply, a Routine, a Card and a work folder that cannot be read say nothing (#4549).
promise: The plugin and the pages read the same files from one reply.
runtime: 0.3 s
also guarded by: docs/engine-probes/chat-surface/probe.mjs (the same on the pinned Engine, and that the note is not kept in the person's message)
decision: new
