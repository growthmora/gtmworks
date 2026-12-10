file: `request-queues-off.spec.ts`
promise: The three request queues are gone (#930, spec #926): with a Contributor's waiting request for an Agent, their request to open an Agent hidden from them, an Agent's proposed model change from their Conversation, a made request with the look it gave its Agent, and their log rows written straight into the database, "Waiting on you" neither lists nor counts the three items, which waiting_list no longer returns (#1093)
promise, in the column, the sidebar's count or Home; Settings has no "Proposal waiting" mark, no number on Agents and no note on the Agent's page for the Owner or the Contributor; the Conversation they came from draws no request, access or change card; the Agent the old request made keeps its look; the log rows read in words that link nowhere.
promise: A Manager and a Contributor have no way in to ask for an Agent: no sidebar tile, no Settings link, and Lead's ordinary chat at `?new=agent` and `?new=ready` (#1012).
runtime: —
also guarded by: components/approval-queue.test.tsx (the three kinds left out)
also guarded by, removed-off.test.mjs (no product code names the three tables or their functions)
decision: new

## Cases

| `request-queues-off.spec.ts` "a request, a request to open an Agent and a change proposal written straight into the database are neither listed nor counted in Waiting on you" | stays | Through the server and the database: waiting_list no longer returns the three items (#1093), and the column, the sidebar's count and Home leave them out with no button to answer them. |
| `request-queues-off.spec.ts` "Settings draws no waiting badge for a proposal, on Agents or on the Agent's page" | stays | Through the server, for the Owner and for the Contributor whose Conversation it came from: no mark on the Agents list, no number beside Agents and no note under the Agent's tabs. |
| `request-queues-off.spec.ts` "the Conversation the requests came from draws no request, access or change card" | stays | Through the server: the Conversation's page draws none of the three cards and no answered line. |
| `request-queues-off.spec.ts` "an Agent's Look that an old request made still draws" | stays | Through the server and the database: the look row keeps its request's id, and the Agent's face draws its shape, colour and temperament. |
| `request-queues-off.spec.ts` "the Activity log still reads the rows already written about a request, in words that link nowhere" | stays | A report through the server: the log rows a previous release wrote about a request, an opening and a proposal read in words, with no link. |
| `request-queues-off.spec.ts` "a Manager and a Contributor have no way in to ask for an agent; a Viewer has none either" | stays | Renamed from "a Manager and a Contributor ask for an agent from the sidebar; …" (#1012): only an Administrator adds an Agent (decision 0074, point 8), so a Manager and a Contributor see no sidebar tile and no Settings link, and get Lead's ordinary chat with no hint line and no gallery at `?new=agent` and `?new=ready`; a Viewer has no tile and no link, is told they cannot ask in the chat and finds no way to ask in Settings. |
