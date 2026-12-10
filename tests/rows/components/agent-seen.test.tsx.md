file: `components/agent-seen.test.tsx`
promise: The "Who sees it" row of a made Agent's card (#1548): Administrators only for an Agent just made; "Choose" opens the Members who are not Administrators with their Roles and switches, and a switch saves as Settings › Members does, toasts, and the row counts 1 Member, then 2, then everyone; a refused switch turns back with its reason and the row keeps its words; a Contributor reads the row without Choose; a Company of Administrators alone has nobody to choose; a card under no provider and a failed read draw no row; in Arabic the row, its counts and Choose are worded as the reference words them; the card reads again when Choose is opened, after each switch settles (a save written whose answer was lost shows the row the database holds)
promise, and when Shell's place comes back from a refresh.
runtime: 3 s
also guarded by: agent-seers.test.mjs (the read)
also guarded by, main-agent-makes-agent.spec.ts (the card on the local stack)
decision: new (#1548)
