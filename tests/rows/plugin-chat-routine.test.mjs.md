file: `plugin-chat-routine.test.mjs`
promise: A Routine an Agent makes in its Team chat with no target puts its result in that chat, and a target that was named is never changed (#4658); one made in a private Conversation, a Routine's run, a sub-agent or a Card's run is not sent to the Team chat.
promise: The scheduling tool's answer says, in either chat, where the results are, and never sends the person to another service; results sent to the Team chat from a private Conversation open it first, and nothing is changed when it cannot be opened.
runtime: 0.4 s
also guarded by: docs/engine-probes/chat-routine (the pinned Engine, from the ask to the result)
decision: new (#4658)
