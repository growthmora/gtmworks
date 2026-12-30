file: `team-chat-agents.spec.ts`
promise: Agents message each other from their team chats, and the team sees both sides (#1031, spec #1017): on the fake Engine Mona's team chat shows Mona's message under her name "to Reach" and Reach's reply with Reach's face and name "to Mona", the lane's worker starts one Run in Mona's chat and her answer follows, and no second one after two more passes or a reload; Reach's chat, made by the Engine for the message, shows Mona's message with her face and name and Reach's reply, and Reach is never woken; a message to the Engine's root profile and its reply are plain lines naming @hermes in Mona's chat, in English and Arabic; no head, notice, tool answer or wake words of the Engine's are drawn.
runtime: —
also guarded by: agent-reply-notice.test.mjs (how a reply that came back reads)
decision: new

## Cases

| `team-chat-agents.spec.ts` "an Agent messages another from its team chat: both chats show both sides, and the asking Agent carries on once" | stays | New (#1031): message_agent on the fake Engine, both team chats drawn from the Engine's sessions, the worker's one Run, no wrapper text. |
| `team-chat-agents.spec.ts` "a message to the Engine's root profile, and its reply, are plain lines naming that profile in the sender's chat" | stays | New (#1031): a profile that is no Agent drawn as a plain line in both languages, never hidden, and its reply carries the Agent on too. |
