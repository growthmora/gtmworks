file: `plan-board-agent-manages.spec.ts`
promise: A Plan board's Admin lets one Agent manage the board, and takes it back (#5563)
promise, through gtmworks's gate and the member tools' route on the real database: off, a member Agent is refused every act of managing and says which permission is missing; on, each works on that board alone, as the Agent.
promise: Only a signed-in Admin gives it; what stays a person's is refused one kind at a time; the Agent changes only the rules it made; its rules run as it, name it and the presser in the log, and start at most one mentioned Agent's Run.
promise: Taken back, or the Agent off the board, made an Observer or removed from the Company, a call already waiting is refused, and every rule it made stops with why and does nothing; given again starts none.
promise: In the browser at 1440 and 390 px, by keyboard: the words are read before it is given, and a stopped rule says why.
runtime: 1.5 min
also guarded by: plan-board-member-agents.test.mjs (the routes reached with it off, and that each act of managing asks for it)
also guarded by, plugin-plan-member.test.mjs (the Agent's tools)
also guarded by, supabase/tests/plan_board_agent_mentions.sql (a mention an Agent asked for)
decision: new (#5563)

## Cases
| `plan-board-agent-manages.spec.ts` "off, a member Agent is refused every act of managing; on, each works on that board, and is refused on another board it is on and for another Agent on the first (#5563)" | stays | The gate, the tools' route and each act's own write are read together on the real database. |
| `plan-board-agent-manages.spec.ts` "only a signed-in Admin of the board gives it or takes it back: a board Member, an Observer, a Guest, an Agent, a rule and an outside assistant are refused on the server (#5563)" | stays | Each standing is the gate's and the store's read of the real database. |
| `plan-board-agent-manages.spec.ts` "a button the Agent made moves the card and mentions another Agent of the board in one press by a person: the log names both, and one Run is asked for (#5563)" | stays | The press, the comment and the request for a Run are written in one transaction of the real schema. |
| `plan-board-agent-manages.spec.ts` "two rules an Agent made, each mentioning an Agent on the other's act, start one Run and no chain (#5563)" | stays | The worker's passes read the real activity. |
| `plan-board-agent-manages.spec.ts` "a rule that names an Agent not on the board, or another board, is refused as it is saved, and one of which that comes true later fails with why and changes nothing (#5563)" | stays | What a rule runs into later is the real board as it is then. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board changes, turns on, turns off and deletes only the rules it made, never a person's or another Agent's (#5563)" | stays | Who made a rule is the row the write locks. |
| `plan-board-agent-manages.spec.ts` "taken back between two calls the second is refused, and so is one that was waiting for the board's lock (#5563)" | stays | A call that waits for the board's lock is seen only on a real database. |
| `plan-board-agent-manages.spec.ts` "taken back with a scheduled rule due, a card event unread and a button on an open page, none of the three changes anything, each says why it stopped, and giving it again starts none (#5563)" | stays | The scheduled, due and event passes run against the real rows, and the press from an open page. |
| `plan-board-agent-manages.spec.ts` "the Agent taken off the board, made an Observer or removed from the Company ends it the same way, and it does not come back with the Agent (#5563)" | stays | The Company's removal of an Agent is the real schema's. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board is refused members and roles (#5563)" | stays | The refusal is the tools' route's and the store's allowlist, and the board is read unchanged after it. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board is refused visibility (#5563)" | stays | The refusal is the tools' route's and the store's allowlist, and the board is read unchanged after it. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board is refused who may comment (#5563)" | stays | The refusal is the tools' route's and the store's allowlist, and the board is read unchanged after it. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board is refused who may add members (#5563)" | stays | The refusal is the tools' route's and the store's allowlist, and the board is read unchanged after it. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board is refused Company editing (#5563)" | stays | The refusal is the tools' route's and the store's allowlist, and the board is read unchanged after it. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board is refused naming a content reviewer (#5563)" | stays | The refusal is the tools' route's and the store's allowlist, and the board is read unchanged after it. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board is refused closing or deleting the board (#5563)" | stays | The refusal is the tools' route's and the store's allowlist, and the board is read unchanged after it. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board is refused archiving or deleting a list (#5563)" | stays | The refusal is the tools' route's and the store's allowlist, and the board is read unchanged after it. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board is refused moving a list to another board (#5563)" | stays | The refusal is the tools' route's and the store's allowlist, and the board is read unchanged after it. |
| `plan-board-agent-manages.spec.ts` "an Agent that manages the board is refused any setting not on the list (#5563)" | stays | The refusal is the tools' route's and the store's allowlist, and the board is read unchanged after it. |
| `plan-board-agent-manages.spec.ts` "at 1440 px an Admin reads what "Manage this board" allows, gives it and takes it back by keyboard, and a stopped rule says why (#5563)" | stays | The words before the press, the focus and a long name's fit are the browser's. |
| `plan-board-agent-manages.spec.ts` "at 390 px an Admin reads what "Manage this board" allows, gives it and takes it back by keyboard, and a stopped rule says why (#5563)" | stays | The words before the press, the focus and a long name's fit are the browser's. |
