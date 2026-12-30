file: `sign-in-box.spec.ts`
promise: On the fake engine, in a private Conversation and in a Team chat (#5402, ADR 0098): an Agent's box asks for a sign-in or a one-time code; an Administrator saves the sign-in, whoever sent the message or an Administrator gives the code, the same reply carries on, and what was typed is in no message, no table, no log and no storage of the browser.
promise: Anyone else is told who can give it and is refused by the server; "Not now", a time that ended, a closed tab and an Engine that starts again each end with one line; it works with the keyboard alone and at 390 px with a long address.
runtime: 60 s
also guarded by: conversation-turns-sign-in.test.mjs (the Turn's holder and the watch), plugin-vault.test.mjs (the tool), docs/engine-probes/vault/probe.mjs (the pinned Engine)
decision: new (#5402)
| `sign-in-box.spec.ts` "in a private chat an Administrator saves a sign-in with the keyboard alone, the same reply carries on, and what was typed is kept by the Engine's vault only" | stays | The whole path of the box, and the search of everything gtmworks keeps for what was typed. |
| `sign-in-box.spec.ts` "in a team chat an Administrator saves a sign-in with the keyboard alone, the same reply carries on, and what was typed is kept by the Engine's vault only" | stays | The Team chat's request comes and is answered over the plugin's own route. |
| `sign-in-box.spec.ts` "in a private chat only an Administrator may save a sign-in: a Manager is told who can, is refused by the server, and lets the Agent go on without it" | stays | The Role is read again at the press. |
| `sign-in-box.spec.ts` "in a team chat only an Administrator may save a sign-in: a Manager is told who can, is refused by the server, and lets the Agent go on without it" | stays | A Team chat holds people of every Role. |
| `sign-in-box.spec.ts` "in a private chat whoever sent the message gives the one-time code, and it is kept nowhere" | stays | The other rule of who may answer. |
| `sign-in-box.spec.ts` "in a team chat whoever sent the message gives the one-time code, and it is kept nowhere" | stays | Who sent the message is read from gtmworks's own record of the chat's writers. |
| `sign-in-box.spec.ts` "in a private chat a box whose time ended says so and sends nothing, at 390 px with a long address" | stays | The box's end by the Engine's own limit, and the narrow screen. |
| `sign-in-box.spec.ts` "in a team chat a box whose time ended says so and sends nothing, at 390 px with a long address" | stays | The same over the Team chat's route. |
| `sign-in-box.spec.ts` "a box is still there after its tab was closed, and an Engine that starts again asks again or says it stopped" | stays | No tab and no restart leaves the Turn waiting. |
