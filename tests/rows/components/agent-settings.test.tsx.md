file: `components/agent-settings.test.tsx`
promise: An Agent's About is a draft: the bar is hidden until it differs, Cancel puts the saved words back with the focus on About and says so, Save sends it and shows what the Engine kept with the toast, a refusal keeps the draft and says so, and every way out while it differs keeps the page, flashes the bar and puts the focus on Save.
promise: (#161)
promise: The Skills heading counts the switches that are on, a learned Skill carries its mark, one Save sends About and every changed Skill in one request, and a reader without the switch sees On and Off.
promise: (#180)
runtime: 3 s
also guarded by: agent-settings.spec.ts (the same on the whole app)
also guarded by; agent-skills.spec.ts (the Skills on the page)
decision: new
