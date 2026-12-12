file: `apps-sheet-for-agent.spec.ts`
promise: Connect apps opened from an Agent's chat ("+" › Connect apps) is for that Agent: the own-tool form and an App opened from the sheet's list start with that Agent ticked under "Who gets access", and opened from the sidebar the main Agent (#2704).
promise: An Administrator reaches the own-tool form from "Add your own tool" beside the sheet's search, without scrolling, on a phone and on a desktop; a Member who is not one has no such button (#2706).
runtime: —
also guarded by: components/settings-apps.test.tsx (the header button alone)
decision: new (#2942)

## Cases

| `apps-sheet-for-agent.spec.ts` "Connect apps opened from board-watch's chat ticks board-watch in the own-tool form and in an App opened from the list" | stays | A journey across the built app (#2704): the Agent the chat page names travels through the composer's "+" into the sheet and stays as it moves between its Apps, read for two Agents on their own profiles in the fake Engine. |
| `apps-sheet-for-agent.spec.ts` "opened from the sidebar, for no Agent, the own-tool form ticks the main Agent" | stays | The same sheet opened for no Agent keeps the main Agent ticked as before (#2704), read from the database's main mark. |
| `apps-sheet-for-agent.spec.ts` "an Administrator reaches the own-tool form from the sheet's header without scrolling, on ${label}" | stays | The header's button measured in a real layout at a phone's and a desktop's width (#2706): only a browser lays the sheet out, and the acceptance of #2706 asks it proved on a phone and on a desktop in the built app, with the Role read through the server. |
| `apps-sheet-for-agent.spec.ts` "a Member who is not an Administrator has no "Add your own tool" in the header" | stays | Permissions: the Shell reads the Role through the server, and a Manager is not given the button (#2706). |
