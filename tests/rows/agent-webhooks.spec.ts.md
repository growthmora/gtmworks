file: `agent-webhooks.spec.ts`
promise: An Agent's incoming webhooks on its Tools tab (#3707 closing slice): an Administrator adds a route and sees its secret once with how to sign, copies its public address, an event signed with that secret and sent there with no session starts one Run and one Activity log line (#4203), the route is turned off and on and deleted, and a bad name or empty prompt never reaches the Engine; a Manager, a Contributor and a Viewer read the routes with no way to change them, and the route refuses them.
promise: With DELIVERY_SHOTS=1 a test defined only then writes the delivery screenshots of the webhooks section for each role that sees the Agent's Tools tab at 1440 and 390, dark.
runtime: 5 s
also guarded by: webhooks.test.mjs (the Engine's webhook routes, secret once, toggle and delete, no browser)
also guarded by, route-permissions.test.mjs (any Member reads them, an Administrator changes them)
decision: new (#3707)

## Cases

| `agent-webhooks.spec.ts` "an Administrator adds a route whose secret is shown once with how to sign, an event sent to its address starts a Run, it is toggled and deleted, and a bad name never reaches the Engine" | stays | Added with #3707, extended by #4203. Only a browser shows the Engine's own webhook routes reached from the Agent's Tools tab: a route made with its secret shown once and gone after Done and reload, its public address copied and answering an event, the route toggled and deleted after asking, and invalid input refused before the Engine is asked. |
| `agent-webhooks.spec.ts` "a Manager, a Contributor and a Viewer read the Agent's webhooks with no way to change them, and the route refuses them" | stays | Added with #3707. Only a browser shows each read-only Role's Tools tab listing the route with only Copy address and no change control, while the server refuses their direct create and remove. |
