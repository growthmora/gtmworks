file: `plan-board-push-client.test.mjs`
promise: The browser notifications switch's client logic and a page load's quiet renewal (#4131): a browser without the push APIs is unavailable, one that denied them is blocked, one already allowed is on and refreshed through the Add-on's push route without turning it on again and leaves another person's subscription alone, and the switch turns notifications off and on, unsubscribing the browser and deleting or writing the Add-on's subscription row.
runtime: 0.1 s
also guarded by: plan-board-notifications.spec.ts (the same in a browser through the gate and Settings), plan-board-phones.spec.ts
decision: new (#4131)
