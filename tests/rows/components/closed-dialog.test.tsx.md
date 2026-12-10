file: `components/closed-dialog.test.tsx`
promise: A closed native `gw modal` dialog the server draws is hidden by `shell.css` alone, before its own lazily loaded CSS arrives, shows once opened and hides again once closed; the copied Radix dialog, a `div.gw.modal`, keeps its box (#1414).
runtime: 1 s
also guarded by: new-card.test.tsx
also guarded by, team-dialog.test.tsx
also guarded by, archive-confirm.test.tsx (each dialog opened and closed)
decision: new
