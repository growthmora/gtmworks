file: `team-chat-administrator.spec.ts`
promise: In the main Agent's Team chat the team tools work for the Administrator who wrote the message, and for nobody else (#4607, ADR 0085): the message goes with its writer and is marked under its own name, never the chat's session; an Agent made there is in the sidebar with no reload and in the Activity log under their name; a Member is refused before, after and behind an Administrator's Turn, and so is an Administrator whose Role was changed.
runtime: 110 s
also guarded by: plugin-team-writers.test.mjs (the plugin's rule), docs/engine-probes/team-chat-writer/probe.mjs (the pinned Engine)
decision: new (#4607)
| `team-chat-administrator.spec.ts` "an Administrator asks in the Team chat for an Agent and gets it: it is in the sidebar with no reload, and the Activity log names them" | stays | The whole path: the send, its mark, the act read from the live chat and the page drawn again. |
| `team-chat-administrator.spec.ts` "an Agent made before the page was watching the chat is in the sidebar all the same" | stays | A Turn over before the page's live read reaches the server is in no line of it. |
| `team-chat-administrator.spec.ts` "an Agent made before the watch was watching the chat is in the sidebar all the same" | stays | The same with the watch refused, as on a chat's first message. |
| `team-chat-administrator.spec.ts` "a Member who asks in the same chat right after is refused with the reason, and one who asks while an Administrator's Turn runs is too" | stays | One session for everyone: the case a mark on the session would get wrong. |
| `team-chat-administrator.spec.ts` "another Agent's Team chat carries no right, and an Administrator whose Role was changed asks in vain" | stays | The right is asked of the database at each message, and only for the main Agent. |
| `team-chat-administrator.spec.ts` "an Administrator who presses a button on an Agent's page brings no right to the Turn it starts, and their own next message does" | stays | A press's words are an Agent's (ADR 0086), and a Team chat's right is kept under the message, not the session. |
