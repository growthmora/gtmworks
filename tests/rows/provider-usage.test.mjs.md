file: `provider-usage.test.mjs`
promise: How much of each subscription's usage is spent and when it resets (#3707, the Models slice) is read as the Engine puts it on its model list: a provider's own windows for one account, each account's windows for several, named by the root pool's entry of the Engine's label, which never leaves the driver; an account the Engine could not read is not known, a label no entry or several hold names none, and an unread list is no answer.
runtime: 1 s
also guarded by: provider-usage.spec.ts (the meters on Settings › Providers), engine-read-plans.test.mjs (the read joins the models part's one call)
decision: new (#3707)

## Cases

| `provider-usage.test.mjs` "each subscription's spent share and reset are read as the Engine gives them, by provider or by account, and never its label" | stays | Added with #3707. The driver clamps each spent share to 0-100, keeps the reset as a time and whether the window stops the account, drops a window it cannot read, names an account by its one pool entry, leaves an unread account null and a shared or unknown label out, carries no email, and answers null when the list cannot be read. |
