file: `learning.spec.ts`
promise: Settings › Learning on the whole app (#28): a learned Skill is listed with its mark and no restore or forget, the section's one learned row, with no rule or lesson (#929).
promise: Every Agent learns by itself (#1483): the Owner is offered no learning mode and no "Learning suggestions", and the server refuses a mode sent anyway, for the Company or one Agent, and either write approval, for one Agent or applied to every Agent, with no profile written; a Manager and a Contributor read what was learned with no control.
runtime: —
also guarded by: company-learning.test.mjs (the reader and the refusals)
also guarded by; components/learning.test.tsx (the section, nothing about modes, rules or lessons)
decision: new
decision, extended (#420, #447, #663)
decision, changed by #929 and #1483

## Cases

| `learning.spec.ts` "the Owner applies the Company's mode and changes one Agent's, and each profile reads back its two values" | removed | #1483: every Agent learns by itself, so there is no mode to apply or choose. What guards its promise now: `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway" (no mode through the page or the route), `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked", and `agent-toolsets.test.mjs` (the managed configuration holds both approvals off). |
| `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway" | stays | What a Role may do through the server (#1483): the Owner is offered no mode, and the route refuses a mode (400) and either write approval (409, held), for one Agent and for every Agent, with no profile written. `company-learning.test.mjs` guards the service and components/learning.test.tsx the section. |
| `learning.spec.ts` "the Owner forgets a rule and brings it back, both written in the log, and a learned Skill has no restore" | removed | #929: the rule record is gone, so there is no rule to forget or bring back; its learned Skill half is the case "a Skill an Agent learned on its own is listed with its mark and no restore". |
| `learning.spec.ts` "a Manager reads the mode and forgets a rule; a Contributor reads both with no control" | removed | #929: the rule record is gone; its mode half is the case "a Manager and a Contributor read the mode with no control". |
| `learning.spec.ts` "a Skill an Agent learned on its own is listed with its mark and no restore" | stays | Through the page and the Engine (#28, #181): a Skill the Engine says the Agent learned on its own carries its mark with no restore or forget, because the pinned Engine has no route for either, and it is the section's one learned row (#929). components/learning.test.tsx checks the drawn controls. |
| `learning.spec.ts` "a Manager and a Contributor read the mode with no control" | removed | #1483: there is no mode to read; renamed to "a Manager and a Contributor read what was learned with no control", which keeps its permission half. The server's refusal of a mode sent anyway is now the Owner's case "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway", since no Role may set one. |
| `learning.spec.ts` "a Manager and a Contributor read what was learned with no control" | stays | Permissions through the page (#28): a Manager reads what was learned with no choice, and a Contributor reads it read only with no restore. |
