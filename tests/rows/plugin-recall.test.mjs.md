file: `plugin-recall.test.mjs`
promise: What an Agent recalls in a chat is what its person may read (ADR 0072), under the plugin's wrap of Hermes's `session_search` with a stand-in for the Engine's store and tool and for gtmworks's server: browsing, searching past thousands of another's hits, a title, reading and scrolling answer from their own Conversations, the Agent's Team chat and Routines and the chat's own parts, and from no other.
promise: A chat several people read recalls no private Conversation; another Agent's sessions are read only when gtmworks says so; an ask with no answer reads nothing; a call another check refused stays refused, and every other tool goes on as it was.
runtime: 3 s
also guarded by: agent-recall.test.mjs (who may ask)
also guarded by, supabase/tests/agent_recall.sql (which sessions they are)
also guarded by, docs/engine-probes/session-recall (the same on the pinned Engine)
decision: new (#3902)
