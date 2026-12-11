| `agent-missing.spec.ts` | #1058 (spec #1054), on the fake Engine: an Agent whose profile the Engine no longer holds is drawn as Missing in the Agents list and on its page, in English and Egyptian Arabic, with the one line to restore the Engine's backup or remove it, and no profile is made for it; the Agents page in the sidebar names it Missing too; a Conversation with it says the Agent is missing and a send is refused with nothing started. | 0.4 s | — | new |
## Cases

| `agent-missing.spec.ts` "the Agents list and its page name the missing Agent in both languages, and no profile is made for it" | stays | #1058: the missing state on the list, the page, both catalogues, and that opening either makes no profile. |
| `agent-missing.spec.ts` "the Agents page in the sidebar names the missing Agent too" | stays | #1058: the other Agents list, drawn with the Company's Agents. |
| `agent-missing.spec.ts` "a Conversation with the missing Agent says so and sends nothing" | stays | #1058: the Conversation's own line, and a send refused with no Run started. |
