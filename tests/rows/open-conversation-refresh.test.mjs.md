file: `open-conversation-refresh.test.mjs`
promise: #2538: every save that changes an Agent's stored prompt asks Hermes's prompt refresh, so a Conversation already open uses it from its next Turn.
promise: Over the Hermes wire fake, with a stand-in for Hermes's replay of a session's stored prompt (rebuilt only once a refresh was asked since the session's own epoch): an Agent's instructions saved and a Skill switched on reach the same Conversation's next Turn, and a Skill switched off leaves its index.
promise: A Skill written into an Agent, and a hub Skill installed, removed for the Agent and installed for the Company, each reach the next Turn; a hub update asks for the refresh; a Skill write the Engine acknowledged but could not read back still asks, and a save the Engine did not take asks for nothing.
promise: A refresh the Engine fails, or an older plugin lacks the route for, leaves the instructions, Skill switch, Skill write, and (on a failing Engine) hub install and removal written and answers `openKept`, and the open Conversation keeps its old prompt.
promise: The words for that answer are in both languages.
runtime: 0.5 s
decision: new
