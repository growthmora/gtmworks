file: `settings-memory.spec.ts`
promise: The Memory tab of an Agent's Settings page (#193): its own address, focus and arrow keys, the same notes as the details panel, the Company knowledge link choosing the main Agent the reader sees, else the first one, in both languages (#2067)
promise, a Viewer reading it with no buttons, and an Agent hidden from a Member opening the Agents list
runtime: 15 s
also guarded by: settings-overlay.test.mjs (the address and the link's Agent)
also guarded by, components/settings-memory.test.tsx (the tabs and the shared rows)
decision: new

## Cases
| `settings-memory.spec.ts` "the Owner opens an Agent's Memory tab by pointer, at its own address, and the arrow keys move between its tabs" | stays | The tab is a server-drawn state of the overlay's route (#193): only the whole app shows the address changing between the tabs, the focus after each move and the notes read from the Engine for that Agent. `components/settings-memory.test.tsx` guards the tabs and their focus; the address itself `settings-overlay.test.mjs`. |
| `settings-memory.spec.ts` "a Viewer reads the notes with no buttons, and an Agent hidden from them opens the Agents list instead" | stays | What a Role may see through the server (#193): a signed-in Viewer reads the main Agent's notes with no Reset, and an Agent hidden from them is not found, so the Agents list is drawn. Isolation keeps its whole-app journey (#15); the Owner-only Reset is `agent-memory.test.mjs`. |
| `settings-memory.spec.ts` "Company knowledge opens the memory of the main Agent, else the first Agent the reader sees" | stays | The link's Agent is chosen from the Agents the reader sees (#193, #2067), which only the whole app has: with two Agents it opens the main one, with no main in the list the first one, in English and Arabic, and with no Agent visible no link is drawn. `settings-overlay.test.mjs` guards the choice alone. |
