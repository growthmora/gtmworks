file: `whiteboards-agent.spec.ts`
promise: An Agent draws and changes a whiteboard while the person watches (#5051, ADR 0092): the card under its reply, the board beside the chat or on its own page, nodes arriving with no reload, its face and name while it works, the turn taken back in one press, and whose board it is in a Team chat and for a Viewer.
runtime: 1 min
also guarded by: plugin-whiteboards.test.mjs, whiteboard_agents.sql (every refusal)
decision: new (#5051)

## Cases

| `whiteboards-agent.spec.ts` "the board opens beside the chat; what the Agent adds arrives while the person writes to it and moves a node, and one press takes the turn back" | stays | At 1440: the chat, the plugin's route, the database, the board's socket and the canvas together, a node moved by hand while the Agent adds others, the right-click menu whole beside the chat (#5148), and an undo that leaves what the person changed and says so. |
| `whiteboards-agent.spec.ts` "at ${width} the card opens the board's own page, where nodes arrive without a reload and the turn is taken back" | stays | At 900 and 390, where the chat is too narrow for both. |
| `whiteboards-agent.spec.ts` "in a Team chat the board is its writer's: they open it from the card, and another Member is told no more than that they cannot" | stays | Two people signed in on one Team chat. |
| `whiteboards-agent.spec.ts` "asked by a Viewer the Agent reads a shared board and changes none" | stays | The Role read by the server for the person whose message it is. |
| `whiteboards-agent.spec.ts` "an Agent leaves alone a node whose note is being written, also after the tab was out of sight, and its archiving is taken back with the rest of its turn" | stays | The page says over its socket which node is being written in, and restores the board before it takes the turn back. |
