file: `home-agents.spec.ts`
promise: Home lists the Company's real Agents, the same ones in the same order the sidebar shows this reader, each with the Card it is working on now: its newest In progress on the Company's Engine board, read in the browser (#460, #846).
promise: Pressing an Agent's card opens the person's Conversation with it, the same place as its tile in the menu, and the Card it works on stays a link of its own (#1550).
runtime: —
also guarded by: supabase/tests/member_agent_visibility.sql (which Agents a reader sees)
decision: new

## Cases

| `home-agents.spec.ts` "a Company with only its main Agent finds one tile, named Lead, and no fixed role" | stays | A Company whose only Agent is its main Agent shows one tile on Home, named Lead, with none of the four legacy role Agents. |
| `home-agents.spec.ts` "a Member sees the main Agent first, then the made Agent shown to them, and no hidden Agent" | stays | The same Agents in the same order the sidebar shows a Contributor, main Agent first, and the Agent hidden from them has no tile. |
| `home-agents.spec.ts` "the Card an Agent is working on now is its newest In progress, a link under its own tile, and the others are not working" | stays | An Agent's newest Card In progress on the fake Engine's board is a link that opens it over the board, under its own tile only: an older one In progress, a newer one stopped on a question and one in Planned are not it, and another Agent's newer Card is under that Agent's tile alone; every other tile reads Not working now (since #846 on the Engine's board, the competing cases of unit.test.mjs's old `currentAgentCard` test carried over). Renamed by #846 from "the Card an Agent is working on now is a link under its own tile, and the others are not working". Since #1550 the Card's link is the tile's `.authored-title`, above the card's stretched link, and a press on it still opens the Card. |
| `home-agents.spec.ts` "pressing an Agent's card on Home, away from its Card's title, opens the person's Conversation with it at ${width}" | stays | #1550: at 1440 and 390, a press on the card's own padding, where only the stretched link over its face and name lies, opens `/c/rs-learning/chat/<agent>`, the same place as its tile in the menu, and the card is 44px or taller. |
| `home-agents.spec.ts` "an Agent's card is reached by keyboard as its face and name, named Chat with the Agent, and holds no link inside a link" | stays | #1550: Tab reaches the one link in the card, its accessible name is "Chat with Meta Ads" from `chatWithAgent`, the heading keeps the Agent's name, Enter opens the Conversation, and the Card's link is not nested inside it. |
