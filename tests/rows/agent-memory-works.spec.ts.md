file: `agent-memory-works.spec.ts`
promise: An Agent's Memory tab shows how its memory works and its long-term memory; an Administrator changes each, every change is in the Activity log, and a provider is used only once the Engine says it is ready (#3707).
promise: A Viewer reads both and changes neither, by the page or by the routes (#3707).
runtime: 5 s
also guarded by: engine-memory-curator.test.mjs (the Engine calls behind it, no browser); engine-settings.test.mjs (the three memory settings on the listed keys)
decision: new (#3707)

## Cases

| `agent-memory-works.spec.ts` "an Administrator changes how an Agent's memory works and gives it a long-term memory once it is ready" | stays | Added with #3707. Only a browser shows the switches, the size segments and the reminder select writing the Agent's own profile through the Engine, each change logged once with its setting; and the long-term memory choices: one the Engine can't run is offered disabled, one that needs setting up opens its form, is refused while the Engine says it is not ready, is used once it is, and Built-in notes only takes it back, each change logged. |
| `agent-memory-works.spec.ts` "a Viewer reads how an Agent's memory works and its long-term memory, and can change neither" | stays | Added with #3707. The page draws every control disabled with the owner-only note, and the routes themselves refuse a Viewer's change (403 on both writes) and a provider's fields (403), so the limit is the server's, not the page's. |
