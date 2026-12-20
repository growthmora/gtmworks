file: `provider-usage.test.mjs`
promise: How much of each subscription's usage is spent and when it resets (#3707, the Models slice) is read as the Engine puts it on its model list: a provider's own windows for one account, each account's windows for several, named by the root pool's entry of the Engine's label, which never leaves the driver; an account the Engine could not read is not known, a label no entry or several hold names none, and an unread list is no answer.
runtime: 1 s
also guarded by: provider-usage.spec.ts (the meters on Settings › Providers), engine-read-plans.test.mjs (the read joins the models part's one call)
decision: new (#3707)
