file: `outside-assistant-questions.spec.ts`
promise: An Outside assistant leaves the person who signed it in a question that stands in their Inbox alone, with its name, once however often it is sent, and it alone reads the answer pressed there; it changes and withdraws its own, each act named in the Activity log; no tool, route, database call or Agent it writes to answers a question with its sign-in; revoking it closes its open questions and says so (#5561, ADR 0107).
runtime: 50 s
also guarded by: supabase/tests/assistant_questions.sql (whose each question is, who may answer, and both ways to revoke)
also guarded by, components/question-cards.test.tsx (how the card draws), plugin-questions.test.mjs (the plugin's reading of the assistant's mark)
decision: new (#5561)

## Cases

| `outside-assistant-questions.spec.ts` "a question left through the tool stands in its person's Inbox alone, with the assistant's name, once however often it is sent, and the answer is read back by that assistant alone" | stays | Two real sign-ins of one person through /mcp, three people's Inboxes and the answer pressed in the browser, end to end. |
| `outside-assistant-questions.spec.ts` "the assistant changes its question, so an answer to the earlier words is refused, and withdraws it; another assistant can do neither, and the Activity log names it on each" | stays | A page that shows the earlier words while the assistant changes them, then Done and the Activity log's own page. |
| `outside-assistant-questions.spec.ts` "no way in answers a question with an assistant's sign-in: not a tool, not the Inbox's route, not the Agents', not the database's API, and not through an Agent it writes to" | stays | Every route called with a real token of an assistant, as a bearer and as a session cookie, over an Agent's question and its own. |
| `outside-assistant-questions.spec.ts` "an Agent closes no question as answered in a Turn of the person's that an assistant steered or answered in, and does in one that is theirs alone" | stays | The steer and the answer through /mcp into a Turn the person began in the browser, and what the server remembers of them when the Agent's tool calls. |
| `outside-assistant-questions.spec.ts` "revoking the assistant closes its open questions and says so on them, and signing in again brings none back" | stays | The Revoke button, Auth's own consent and the Inbox together. |
