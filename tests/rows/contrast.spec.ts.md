file: `contrast.spec.ts`
promise: Text contrast on the key screens, read from the styles the browser draws with and never from a picture: every visible text run of the visual lane's screens (Home, the board, the chat, Agents, an Agent's details, Members, Numbers, Approvals, Recurring tasks, a standing permission on an Agent's Settings page, each with the state the lane gave it, and sign-in) keeps 4.5:1 in the dark theme, in Arabic and English at 1440 and 390, and the quiet labels of Home and the board keep 4.5:1 and stay weaker than the body text in the light theme.
promise: (moved from visual-lane.spec.ts when the visual lane went, #257, #805; the old board's Card page left with it, #846)
promise: The chat with a proposed change left with the old Conversation record (#883)
promise; the busy Agent's Conversation holds its open Engine Run.
promise: The proposal on the Agent's Settings page left with the request queues (#930).
runtime: —
also guarded by: contrast-measure.spec.ts (the measure itself)
also guarded by; first-run.spec.ts (first run's form)
decision: new (#805)

## Cases

| `contrast.spec.ts` "every key screen keeps its text at 4.5:1 in ar, dark and light" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `contrast.spec.ts` "every key screen keeps its text at 4.5:1 in the dark theme, and its quiet labels weaker than the body" | stays | Contrast is never removed (#218): the lane measures the quiet labels too (#257, #805), on the one English, dark interface since #3700 (ADR 0070). |
| `contrast.spec.ts` "the sign-in page keeps its text at 4.5:1 in the dark theme at 1440 and 390" | stays | Contrast is never removed (#218): the page a visitor sees first, signed out, so it has no Member's language (#805). Since #3700 one English, dark test (ADR 0070). |
