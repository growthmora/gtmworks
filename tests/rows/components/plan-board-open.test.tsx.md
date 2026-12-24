file: `components/plan-board-open.test.tsx`
promise: A press of Work or the Plan tab asks which board the person viewed last as it is made and opens that one, never one the router kept; it goes to the Plan board's Home when that cannot be told, hands the address to the Plan board's page already on screen, and goes nowhere once the person has pressed something else (#4547).
runtime: 0.3 s
also guarded by: plan-board-work-opens.spec.ts (the same in the browser, on the real Add-on)
decision: new (#4547)
