file: `conversation-turns-team-commands.test.mjs`
promise: A command or a Skill run on an Agent's Team chat (#4476, ADR 0090) goes through the one watch held on the chat, on the plugin's `command` call: a Skill answers the message to send and a command its words, on the profile's own Bot Chat, with nothing sent by running it, and a watch opened for it is let go after.
promise: While the Agent works a Skill still answers and /plan says the Agent is busy, and a slow command holds up no Stop.
promise: A command the Engine refuses on a Bot Chat, a plugin of an earlier release, an Engine out of reach and an answer that never came are told apart; only a command that builds a message is told as not run when its answer was lost.
runtime: 1 s
also guarded by: plugin-team-watch.test.mjs (the Engine's route itself)
also guarded by; docs/engine-probes/team-chat-viewer.md, question 6 (the pinned Engine)
decision: new (#4476)
