file: `components/card-window-edit.test.tsx`
promise: A Card's title or description saved over text someone else changed meanwhile (#1743): refused once, the typed words stay in the field; nothing is shown as the Card's text now until a read asked after the refusal has come back, then the title as a line, or the description drawn read-only, is shown under the field and the next Save or Done is sent over it and lands; a read again that does not come back keeps the field and the words, and a Save meanwhile is still sent over the text the field started from.
runtime: 1 s
also guarded by: kanban-card-edit.spec.ts (two signed-in people on one Card over the fake Engine)
also guarded by, company-card-edit.test.mjs (the route refusing a save over changed text)
decision: new (#1743)
