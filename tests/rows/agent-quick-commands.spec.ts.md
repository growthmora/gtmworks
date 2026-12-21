file: `agent-quick-commands.spec.ts`
promise: An Agent's quick commands on its Settings tab (#3707 closing slice): an Administrator adds an alias to a gtmworks command on the Agent's Engine profile, a duplicate or invalid name or target is refused, it is removed, added back, listed in the Agent's chats and typed there resolves to its target with the person's Role checked; a Manager, a Contributor and a Viewer read the list with no way to change it, and the route refuses them.
promise: With DELIVERY_SHOTS=1 a test defined only then writes the delivery screenshots of the Agent Settings tab's Quick commands group for each role that sees it at 1440 and 390, dark.
runtime: 5 s
also guarded by: quick-commands.test.mjs (the alias on the Engine profile and the chat gate, no browser)
also guarded by, route-permissions.test.mjs (any Member reads them, an Administrator changes them)
decision: new (#3707)

## Cases

| `agent-quick-commands.spec.ts` "an Administrator adds an alias quick command, sees it refused twice, removes it, adds it back, and a chat lists and runs it as its target" | stays | Added with #3707. Only a browser shows the alias saved in the Engine profile and its socket catalogue, the duplicate and invalid alerts, removal, the chat "/" list offering the alias and hiding one whose target is held, and typing it resolving to the command it names. |
| `agent-quick-commands.spec.ts` "a Manager, a Contributor and a Viewer read the Agent's quick commands with no way to change them, and the route refuses them" | stays | Added with #3707. Only a browser shows each read-only Role's Agent Settings tab listing the alias with no control and the note that an Administrator changes them, while the server refuses their direct create and remove. |
