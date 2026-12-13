file: `apps-add-outcomes.spec.ts`
promise: Connect apps lists an app whose test has not answered under Connected, and moves it to Waiting for you only when its test says it waits; the Waiting count counts only the apps that wait (#3042).
promise: An Add whose Activity log line could not be written says the server was added and its line is missing, never "not added", and reads the Apps again; the next Add writes that line once and an ordinary repeated Add writes none (#3042).
promise: A preset (Odoo) added for two Agents, one failing, keeps each Agent's outcome when the list read after the Add turns its card into the added server's own (#3042).
runtime: —
also guarded by: components/settings-apps.test.tsx (the panel and the groups alone)
also guarded by; company-apps.test.mjs (the Add's answer and the retry's line)
also guarded by; supabase/tests/company_apps.sql (record_app_connected_missing)
decision: new (#3042)

## Cases

| `apps-add-outcomes.spec.ts` "Connect apps lists an app still being checked under Connected, and moves it to Waiting for you only when its test says it waits" | stays | A journey across the built app (#3042): the sheet's list is read from the fake Engine, each app's own test held in the browser as a slow Engine holds it, and the groups move only when the test answers. |
| `apps-add-outcomes.spec.ts` "an Add whose Activity line could not be written says added with its line missing, and Add again writes the line once" | stays | The Engine, the database and the page together (#3042): the server is turned on in the fake Engine while the database refuses the log write, and the retry's line is written by the database function, counted in the Activity log. |
| `apps-add-outcomes.spec.ts` "a preset added for two Agents, one failing, keeps each Agent's outcome as its card becomes the added server's" | stays | The card changes kind only when the running app reads the list again from the Engine (#3042): one Agent's server create fails in the fake Engine, the other's is added, and the outcomes survive the switch. |
