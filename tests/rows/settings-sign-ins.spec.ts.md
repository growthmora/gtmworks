file: `settings-sign-ins.spec.ts`
promise: On the fake engine, Settings › Saved sign-ins (#5403, ADR 0098): an Administrator adds, changes and removes a sign-in with the keyboard alone, an Agent fills it with no box in the chat, one saved in a chat shows here, and what was typed is in no answer, no table, no log and no storage of the browser.
promise: No other Role and no Administrator of another Company reads or changes one; at 390 px a 60-character site and Arabic names fit, and a vault that cannot be opened says so.
runtime: 45 s
also guarded by: saved-sign-ins.test.mjs (the Engine's side), sign_in_change_log.sql (the log's row), docs/engine-probes/vault/probe.mjs (the pinned Engine)
decision: new (#5403)
| `settings-sign-ins.spec.ts` "an Administrator adds, changes and removes a sign-in with the keyboard alone, an Agent fills it with no box, and the passwords are kept by the Engine's vault only" | stays | The whole path, and the search of every answer, table and log for what was typed. |
| `settings-sign-ins.spec.ts` "a sign-in saved in a chat shows here, and two for one site are told apart, changed and removed alone" | stays | The chat and the page read one vault, and two accounts of one site are the person's to tell apart. |
| `settings-sign-ins.spec.ts` "no other Role sees the list or reaches it, nor does an Administrator of another Company" | stays | Every Role and another Company, at each route. |
| `settings-sign-ins.spec.ts` "a request that is not this page's, or lacks what it needs, is refused and nothing is written" | stays | The server cuts and checks what a page would have. |
| `settings-sign-ins.spec.ts` "at 390 px a 60-character site and Arabic names fit, and a vault that cannot be opened says so and offers nothing to add" | stays | The narrow screen, Arabic, and a vault that is there and cannot be opened. |
