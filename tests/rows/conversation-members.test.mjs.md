file: `conversation-members.test.mjs`
promise: Asked "will Mona see it?" in an Administrator's Conversation with Lead (#3371), the send marks Lead's session with the Company's Members, each with a Role and the Agents they may talk to, read as agent_visible_to decides (lib/agent-seers.mjs teamMembers), so the plugin's read answers truly: a Contributor who cannot talk to an Agent is not among its readers, an Agent chosen for her is, and every Member talks to the main Agent.
runtime: 0.5 s
also guarded by: plugin-read-team.test.mjs (the read tool's answer and its wording)
also guarded by, agent-seers.test.mjs (the Members' read itself)
decision: new (#3371)
