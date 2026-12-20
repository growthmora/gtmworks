file: `provider-usage.spec.ts`
promise: Settings › Providers says how much of each subscription's usage is spent and when it resets (#3707, the Models slice): a thin meter per window the Engine read, the account row warned once a window that stops the account is 90% spent, an account the Engine could not read said to be not known, a window that caps some models only named so and never warning the row
promise; no account label the Engine holds reaches the page, and a Manager reads the same meters.
promise: With DELIVERY_SHOTS=1 a test defined only then writes the delivery screenshots of an opened account's meters for each Role that reaches Settings › Models (a Viewer does not) at 1440 and 390, dark.
runtime: 5 s
also guarded by: provider-usage.test.mjs (the Engine's usage read, no browser)
decision: new (#3707)

## Cases

| `provider-usage.spec.ts` "an Administrator reads how much of each subscription is spent and when it resets, warned before an account stops" | stays | Added with #3707. Only a browser shows the rows' states with the nearly-out warning, the opened account's meters with their values and reset time, an unread account's "Not known now", a models-only window named and not warning, and no email on the page. |
| `provider-usage.spec.ts` "a Manager reads the same usage, and no account label reaches their page either" | stays | Added with #3707. Only a browser shows a Manager's Providers page reading the same meters, the usage read joining the models part's plan for every Role. |
