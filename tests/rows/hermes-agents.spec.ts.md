file: `hermes-agents.spec.ts`
promise: The Company's own Agent is its main one and is refused, an Owner removes another, and nothing is attached by hand (#342, #1096)
promise; concurrent removals serialize; every role sees only its own company's agents.
runtime: 42.4 s
also guarded by: engine-agents.test.mjs (the driver)
decision: keep (#218, case by case above)

## Cases

| `hermes-agents.spec.ts` "the Owner connects, names and attaches an agent, confirms profile sharing and chooses a successor on removal" | removed | #342: no Agent is attached by hand any more; its successor journey is the case below. |
| `hermes-agents.spec.ts` "the Owner makes another Agent the main one and removes the main one only after choosing its successor; nothing is attached by hand" | removed | #1096: the main Agent is the Company's own and cannot be moved or removed; its refusal and another Agent's removal are the case below. |
| `hermes-agents.spec.ts` "the main Agent is the Company’s own and is refused; an Owner removes another one" | stays | Permissions and a journey through the server: the Company's own Agent is main and neither moved nor removed, its refusal is shown, another Agent is removed, and no form or route attaches an Agent (#342, #1096). |
| `hermes-agents.spec.ts` "integration: concurrent default changes and first attachments serialize, and sharing cannot race confirmation" | removed | #342: attachments and profile sharing are gone; the race of default changes is the case below. |
| `hermes-agents.spec.ts` "integration: concurrent default changes serialize, so the Company keeps exactly one main Agent" | removed | #1096: no request moves the main mark; the concurrent removals of another Agent are the case below. |
| `hermes-agents.spec.ts` "integration: concurrent removals serialize, and the Company’s own Agent stays main" | stays | Company isolation under concurrent requests: two removals at once both finish, and the Company's own Agent stays its one main Agent. |
| `hermes-agents.spec.ts` "isolation: every company role sees only its own agents; only an Owner changes assignments, and never another company's" | stays | Company isolation and permissions: each Role sees only its own Company's Agents and gets not found for another's, and only an Owner removes another Agent, while the Company's own Agent is refused to its Owner too. |
