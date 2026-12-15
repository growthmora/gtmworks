file: `plan-board-account-apps.spec.ts`
promise: A person's own AI choices on the Plan board, made in gtmworks's Settings › Your account since #3420 (#2584, spec #2350).
promise, With the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise, Settings' Agent choice puts one of the Agents picked for the person first in their @ list, the Add-on refuses an Agent not picked for them and a value that is no id, and none puts no Agent first; "Use AI features" off takes the AI acts off the person's own card and no one else's, and on puts them back (#2584, #3420).
promise: The @ list offers the Agent the person chose, else the Company's main Agent, first, then the rest by name, and ends with a line that opens the board's Share (#2940).
runtime: 50 s
also guarded by: outside-assistant.spec.ts (the Outside assistants and their Revoke, in gtmworks's Settings)
decision: new (#2584)
decision, extended (#2940)
decision, narrowed (#3420): Applications, AI Settings and Labs left the Plan board; the AI choices are made in gtmworks's Settings

## Cases
| `plan-board-account-apps.spec.ts` "Settings' AI choices: the Agent the @ list offers first and the card's AI acts are the person's own, and change nothing for anyone else (#2584, #3420)" | stays | The person's choices are rows of the Add-on's own schema under its policy, and the card, the @ list and a second person's page are read through the gate on the real database. |
| `plan-board-account-apps.spec.ts` "the @ list offers the Agent the person chose, else the Company's main Agent, first, then the rest by name, and ends with the line that opens the board's Share (#2940)" | stays | Which Agent is the Company's main one and which are picked for a person are gtmworks's rows the Add-on reads through its view in the real database. |
