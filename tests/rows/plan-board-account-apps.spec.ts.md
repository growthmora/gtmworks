file: `plan-board-account-apps.spec.ts`
promise: A person's Applications, AI Settings and Labs pages in the Plan board's Personal Settings, drawn as the reference's account page draws them (#2584, spec #2350).
promise, With the Add-on on each lane's database through its own role and gtmworks's own Outside assistant sign-in (scripts/web.sh, scripts/local-db.sh).
promise: In the browser, in English and in Arabic right to left, in the light and the dark theme: Applications, AI Settings and Labs follow Settings in the Personal Settings sidebar; Applications says it has no application and no API token and its Power-Up admin portal says the person is on no board; AI Settings shows "Use AI features" on and the Agent choice with no preference; Labs draws the reference's empty state, as no Plan board feature is opt-in (#2584).
promise, Applications lists only the signed-in person's Outside assistants with when each was authorized and last used, and under API tokens the token each holds; Revoke on either row ends the assistant at once, so its next /mcp call is refused (401, and a client cannot connect), without touching another assistant of the person or another person's (#2584).
promise, The Power-Up admin portal opens the Power-Ups directory of the person's first board and takes its request off the address (#2584).
promise, AI Settings' Agent choice puts one of the Agents picked for the person first in their @ list, refuses an Agent not picked for them and a value that is no id, and none puts no Agent first; "Use AI features" off takes the AI acts off the person's own card and no one else's, and on puts them back (#2584).
promise: The @ list offers the Agent the person chose, else the Company's main Agent, first, then the rest by name, and ends with a line that opens the board's Share (#2940).
runtime: 90 s
also guarded by: plan-board-account.spec.ts (the sidebar's links)
also guarded by, outside-assistant.spec.ts (the account page's Revoke)
decision: new (#2584)
decision, extended (#2940)

## Cases
| `plan-board-account-apps.spec.ts` "Applications, AI Settings and Labs are drawn as the reference draws them, in English, light (#2584)" | stays | The frame's sidebar, the pages' words and the empty states are the Add-on's own pages, read through the gate's person on the real database. |
| `plan-board-account-apps.spec.ts` "Applications, AI Settings and Labs are drawn as the reference draws them, in English, dark (#2584)" | stays | The theme is gtmworks's own, read from the person's row through the gate on the real database. |
| `plan-board-account-apps.spec.ts` "Applications, AI Settings and Labs are drawn as the reference draws them, in Arabic, light (#2584)" | stays | The direction and the Egyptian Arabic words are the Add-on's catalogues, and the frame is mirrored, on the real database. |
| `plan-board-account-apps.spec.ts` "Applications, AI Settings and Labs are drawn as the reference draws them, in Arabic, dark (#2584)" | stays | The direction, the words and the dark theme together, read from the person's row through the gate on the real database. |
| `plan-board-account-apps.spec.ts` "Applications lists the person's Outside assistants and their tokens, Revoke refuses the assistant's next call, and the portal opens the Power-Ups directory (#2584)" | stays | The grants, the consent and the refused call are Supabase Auth's and gtmworks's /mcp together; only a real sign-in of a real client shows the next call refused. |
| `plan-board-account-apps.spec.ts` "AI Settings: the Agent the @ list offers first and the card's AI acts are the person's own, and change nothing for anyone else (#2584)" | stays | The person's choices are rows of the Add-on's own schema under its policy, and the card, the @ list and a second person's page are read through the gate on the real database. |
| `plan-board-account-apps.spec.ts` "the @ list offers the Agent the person chose, else the Company's main Agent, first, then the rest by name, and ends with the line that opens the board's Share (#2940)" | stays | Which Agent is the Company's main one and which are picked for a person are gtmworks's rows the Add-on reads through its view in the real database. |
