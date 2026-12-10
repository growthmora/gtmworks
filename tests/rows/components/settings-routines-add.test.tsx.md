file: `components/settings-routines-add.test.tsx`
promise: Settings › Recurring tasks’ add form offers “Send the result to {Agent}’s team chat”, checked, to an Administrator and a Manager and to no Contributor or Viewer; the checked choice goes with the add, and a Routine the server made without the chat answers its switch off, so the toast says the result stays with the task, together with a failed log write in that one toast (#1824)
promise; a Routine added to an Agent far down the list is brought into view, marked and focused once the page is read again, and with reduced motion the scroll is instant, while a read that never draws the row leaves the focus on the Add that opened the form (#1782).
runtime: 0.5 s
also guarded by: agent-routines.test.mjs (the setting)
also guarded by, settings-routines.spec.ts (the journey)
decision: new (#1824)
