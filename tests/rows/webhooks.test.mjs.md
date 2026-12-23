file: `webhooks.test.mjs`
promise: Incoming webhooks that wake an Agent (#3707 closing slice): a route is created with its secret shown once, read back, toggled and removed through the Engine's own webhook routes, and the Engine's listener follows each change (#4203); two Agents may use one name; a change the plugin did not take is not called saved; a bad name or empty prompt never reaches the Engine, and a refused key is refused.
runtime: 0.1 s
decision: new (#3707)
