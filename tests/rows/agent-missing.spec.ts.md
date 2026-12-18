file: `agent-missing.spec.ts`
promise: #1058 (spec #1054)
promise, on the fake Engine: an Agent whose profile the Engine no longer holds is drawn as Missing in the Agents list and on its page, in English and Egyptian Arabic, with the one line to restore the Engine's backup or remove it, and no profile is made for it; the Agents page in the sidebar names it Missing too; a Conversation with it says the Agent is missing and a send is refused with nothing started.
runtime: 0.4 s
also guarded by: —
decision: new
## Cases

| `agent-missing.spec.ts` "the Agents list and its page name the missing Agent, and no profile is made for it" | stays | #1058: the missing state on the list, the page, both catalogues, and that opening either makes no profile. Changed (#3700): English only (ADR 0070). |
| `agent-missing.spec.ts` "the Agents page in the sidebar names the missing Agent too" | stays | #1058: the other Agents list, drawn with the Company's Agents. |
| `agent-missing.spec.ts` "a Conversation with the missing Agent says so and sends nothing" | stays | #1058: the Conversation's own line, and a send refused with no Run started. |
