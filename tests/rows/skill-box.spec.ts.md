file: `skill-box.spec.ts`
promise: On the fake engine, in a private Conversation and in a Team chat (#4563, ADR 0083): an Agent offers a Skill of the hub with what it does, its source and the check's result; an Administrator's one press installs it for this Agent or for the Company with the Skills screen's own Activity log row, and the same reply carries on; a Member who is no Administrator reads who can press it, the server refuses them, and a Skill passed over is not offered again.
promise: A Skill the check blocks, one installed already and one with a shared Skill's name say so in one line; a refused press says why.
runtime: 30 s
also guarded by: plugin-skill-box.test.mjs (the tool), skill-hub.test.mjs (the install), docs/engine-probes/skill-box/probe.mjs (the pinned Engine)
decision: new (#4563)
| `skill-box.spec.ts` "in a private chat an Administrator reads the Skill, installs it with one press, and the same reply carries on" | stays | The whole path of the box for one Agent: the Engine's card, the press, the log row and the same Turn. |
| `skill-box.spec.ts` "in a team chat an Administrator reads the Skill, installs it with one press, and the same reply carries on" | stays | The Team chat's own socket and page draw the same box, and the install for every Agent goes to the shared space. |
| `skill-box.spec.ts` "in a private chat a Member who is no Administrator sees who can press it, is refused by the server, and a Skill passed over is not offered again" | stays | Only an Administrator installs, and the server says so. |
| `skill-box.spec.ts` "in a team chat a Member who is no Administrator sees who can press it, is refused by the server, and a Skill passed over is not offered again" | stays | A Team chat holds people of every Role. |
| `skill-box.spec.ts` "a Skill the check blocks, one installed already and one whose name a shared Skill has each say so in one line, with nothing to press" | stays | These boxes come from the session alone, with no card before them. |
| `skill-box.spec.ts` "a box pressed after the reply went on without it tells the Agent once, and a refused install says why and can be pressed again" | stays | The late press is the one case where a message is sent for the person. |
| `skill-box.spec.ts` "of two boxes of one Skill, the one that waits is pressed and the one whose time ran out says nothing to the Agent" | stays | Two boxes of one Skill are drawn at once only in the page, and a stray message would be sent in the person's name. |
