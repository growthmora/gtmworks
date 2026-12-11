file: `conversation-private.spec.ts`
promise: In a team a direct Conversation says it is private, and worked alone it does not, each Conversation its Agent's Engine session (#25, #883).
promise: (the case kept from `rule-suggestions.spec.ts`, whose other cases left with the rule record, #929)
runtime: —
also guarded by: —
decision: moved (#929)

## Cases

| `conversation-private.spec.ts` "in a team a direct Conversation says it is private; worked alone it does not" | stays | Drawn by the server from the Company's work mode in the database: in a team a direct Conversation and an Agent's new chat say they are private, and worked alone they do not. On the Engine since #883. |
