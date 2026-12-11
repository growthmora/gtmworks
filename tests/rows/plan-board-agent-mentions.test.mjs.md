file: `plan-board-agent-mentions.test.mjs`
promise: An Agent mentioned on a Plan card (#1384)
promise, the Add-on's side without its database: the gate's headers for an Agent's request (its Agent and mention) are read only with the gate's key; such a request reaches the three tools' routes alone, and a person's request reaches none of them; the Agents a Member may mention are read for them, none for a Guest; and an Agent's mention is written and read back in Markdown as `[@Name](agent:<id>)`, beside a person's.
runtime: 0.3 s
also guarded by: plan-board-agent-mentions.spec.ts (through the gate, with the store)
decision: new (#1384)
