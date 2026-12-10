file: `main-agent-makes-agent.spec.ts`
promise: An Owner asks the main Agent for an Agent in a Conversation and gets it (#885): the Turn's call of the plugin's tool (a Turn on the Engine's chat socket since #1511, its call the message's `CALL` line) makes the Agent's profile on the wire fake with the given instructions, and the new Agent is in the sidebar with its speciality and its automatic Look and in the Agents list, with no reload, starts with the main Agent's Fallback model, which its page shows (#937)
promise, and answers its first message on its own profile; the Activity log says the Owner made it through the main Agent; only the Owner's Conversation with the main Agent is marked to make an Agent — every Owner's Conversation is marked for App sign-ins (#1133) — and another Agent's ask makes nothing; its card says Administrators only see it, and the Administrator chooses a Contributor there, after which the card counts them and the Agent is in their sidebar (#1548)
promise; a Member sees the new Agent only once it is picked for them.
promise: #886: a Manager's and a Contributor's ask makes no Agent, adds no row to anyone's Waiting on you and marks nothing, and the main Agent says only an Administrator makes Agents; a name already taken and an Engine that cannot make the profile are refused with their reason, and no Agent appears; an Administrator whose Role is changed in Settings by another has the mark taken off and is refused on their next ask in the same Conversation.
runtime: 70 s
also guarded by: made-agents.test.mjs (the tool, the adoption and the slow check on the wire fake)
also guarded by, owner-refused.test.mjs (the refusals on the wire fake)
also guarded by, supabase/tests/main_agent_makes_agents.sql
decision: new

## Cases

| `main-agent-makes-agent.spec.ts` "an Owner's ask makes an Agent that appears in the sidebar and the Agents list with its Look, with no reload, and answers its first message" | stays | New (#885): the whole ask as a person makes it, with the made profile's soul, the row's name, speciality, requester and Look, the main Agent's Fallback model on its page (#937), and the new Agent's first message on its own profile (a Turn since #1511). |
| `main-agent-makes-agent.spec.ts` "the Activity log says the Owner made the Agent through the main Agent" | stays | New (#885): the log page's line and its one row. |
| `main-agent-makes-agent.spec.ts` "only the Owner's Conversation with the main Agent may make an Agent, and another Agent's ask makes nothing" | stays | New (#885, #1133): the plugin's mark to make an Agent is the main Agent's session's alone, every Owner's session is marked for App sign-ins, and another Agent's Turn asks the tool and is refused (a Turn since #1511). |
| `main-agent-makes-agent.spec.ts` "the Administrator chooses a Contributor on the made card, which then counts them, and the Agent is in the Contributor's sidebar" | stays | New (#1548): Choose on the card, one switch, the row it writes and its Activity log line, the card counting 1 Member after a reload, and the Contributor's sidebar. |
| `main-agent-makes-agent.spec.ts` "the new Agent is shown to a Member only once it is picked for them, as any Agent is" | stays | New (#885): ADR 0033 item 5's rule, as for an Agent made in Settings. |
| `main-agent-makes-agent.spec.ts` "a Manager's and a Contributor's ask makes no Agent and waits on nobody, and the main Agent says only an Administrator makes Agents" | stays | New (#886): each asks as a person does and reads the main Agent's refusal; nothing made, no Waiting on you row, no mark on their sessions. |
| `main-agent-makes-agent.spec.ts` "a name already taken and an Engine that cannot make the profile are refused with their reason, and no Agent appears" | stays | New (#886): the tool's two reasons reach the Owner's Conversation, and no tile appears. |
| `main-agent-makes-agent.spec.ts` "an Owner whose Role is changed is refused on their next ask in the same Conversation" | stays | New (#886): the Role changed in Settings by another Owner takes the mark off, and the next ask in the open Conversation is refused. |
