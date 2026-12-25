file: `whiteboards-node.spec.ts`
promise: A node of a whiteboard opened beside the map, in the browser with the database (#5207): each of its four doors with nothing asked of the server, another node in its place, a to-do ticked and undone, a second person's change and deletion arriving in it, at three widths; words being written kept through a lost connection and a reload; and a Viewer who reads all of it and changes nothing.
runtime: 1 min
also guarded by: components/whiteboard-node.test.tsx (what the panel holds, keeps and says), whiteboards-agent.spec.ts (an Agent, and beside a chat), whiteboards-work.spec.ts (its Task and Plan card)
decision: new (#5207)

## Cases

| `whiteboards-node.spec.ts` "at ${width} a node opens by each door, another in its place, a to-do is ticked and undone, and a second person's change arrives in it" | stays | At 1440, 900 and 390: the page's real requests counted as it opens, long Arabic and English measured, a finger, the database, and two people on one node. |
| `whiteboards-node.spec.ts` "what is being written outlives a lost connection and a reload, and somebody else's change meanwhile is said" | stays | The browser's own reload, storage and connection, and 10,000 letters of Arabic read back from the database. |
| `whiteboards-node.spec.ts` "a Viewer opens a node and reads all of it, is given nothing that changes it, and is refused by the server" | stays | The Role read by the server, and the browser's own reduced motion. |
