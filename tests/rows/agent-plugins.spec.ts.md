file: `agent-plugins.spec.ts`
promise: On the fake engine, in a private Conversation and in a Team chat (#4564, ADR 0087): an Agent offers a plugin of Hermes's catalogue with what it adds, who keeps it, its tier, the security check's result, the key it needs and that its code runs beside the Company's sign-ins; an Administrator types the key and installs it with one press, the same reply carries on, and the key is in one request and on no page after it; one that does not run is switched off by itself and the box says so; a Member who is no Administrator reads who can press it and is refused by the server.
promise: The Agent's Tools list its plugins with a switch and Remove for an Administrator, why one does not run, and nothing to press for anyone else; each act is a row of the Activity log.
runtime: 60 s
also guarded by: agent-plugins.test.mjs (the driver and the permission), plugin-agent-plugins.test.mjs (the tool), docs/engine-probes/agent-plugins/probe.mjs (the pinned Engine)
decision: new (#4564)
| `agent-plugins.spec.ts` "in a private chat an Administrator reads the plugin, types its key, installs it with one press, and the same reply carries on" | stays | The whole path of the box: the Engine's card, the key's field, the press, the log row and the same Turn. |
| `agent-plugins.spec.ts` "in a team chat an Administrator reads the plugin, types its key, installs it with one press, and the same reply carries on" | stays | The Team chat's own socket and page draw the same box. |
| `agent-plugins.spec.ts` "in a private chat a plugin that does not run is switched off by itself, and the box says so" | stays | Only the page shows that the person is told, and that the Agent went on. |
| `agent-plugins.spec.ts` "in a team chat a plugin that does not run is switched off by itself, and the box says so" | stays | The same on the Team chat's own socket. |
| `agent-plugins.spec.ts` "in a private chat a Member who is no Administrator reads what it is and who can press it, is refused by the server, and one passed over is not offered again" | stays | Only an Administrator installs, switches or removes, and the server says so. |
| `agent-plugins.spec.ts` "in a team chat a Member who is no Administrator reads what it is and who can press it, is refused by the server, and one passed over is not offered again" | stays | A Team chat holds people of every Role. |
| `agent-plugins.spec.ts` "one the security check calls dangerous has nothing to press, and a box pressed after its reply went on tells the Agent once" | stays | The late press is the one case where a message is sent for the person. |
| `agent-plugins.spec.ts` "the Agent's Tools list its plugins with a switch and Remove for an Administrator, and why one does not run" | stays | The one place where a plugin is switched off or removed. |
| `agent-plugins.spec.ts` "a Member who is no Administrator reads which plugins the Agent has, with nothing to press" | stays | The list is the same page for every Role. |
