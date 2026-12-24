file: `app-box.spec.ts`
promise: On the fake engine, in a private Conversation and in a Team chat (#4561, ADR 0083): an Agent that needs an App puts its box in the reply; an Administrator signs in at a stand-in vendor or types a key there and the same reply carries on; the key is in no message, no record and no other answer; a Member who is no Administrator reads who can press it and the server refuses their press.
promise: A box pressed after its reply went on tells the Agent once, in the person's own chat.
runtime: 145 s
also guarded by: conversation-turns-connection-card.test.mjs (the holder), docs/engine-probes/app-box/probe.mjs (the pinned Engine), scripts/check-install-apps.mjs (a whole install)
decision: new (#4561)
| `app-box.spec.ts` "in a private chat an Administrator signs in from the box, and the same reply carries on" | stays | The whole path of the box: the Engine's card, the vendor's window, the callback and the same Turn. |
| `app-box.spec.ts` "in a private chat a key is typed in the box, and it is in no message, no record and no other answer" | stays | A typed key must never reach a message, a log or another answer. |
| `app-box.spec.ts` "in a private chat a Member who is no Administrator is told who can press it, is refused by the server, and may go on without it" | stays | Only an Administrator connects an App, and the server says so. |
| `app-box.spec.ts` "in a team chat an Administrator signs in from the box, and the same reply carries on" | stays | The Team chat's own socket, viewer and page draw the same box. |
| `app-box.spec.ts` "in a team chat a key is typed in the box, and it is in no message, no record and no other answer" | stays | The key's promise in a chat many people read. |
| `app-box.spec.ts` "in a team chat a Member who is no Administrator is told who can press it, is refused by the server, and may go on without it" | stays | A Team chat holds people of every Role. |
| `app-box.spec.ts` "a box for two Apps keeps Not now when the last is connected first, and an App taken off later is asked for with its button again" | stays | A Turn held by a box with no way on, and a finished press kept for the page, are only seen in the page. |
| `app-box.spec.ts` "an App this install is not set up for says so, and an Administrator can go on without it" | stays | The one state with no form, where Not now has a place of its own. |
| `app-box.spec.ts` "a box pressed after the reply went on without it tells the Agent once, in the person's own chat" | stays | The late press is the one case where a message is sent for the person. |
