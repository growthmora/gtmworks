file: `agent-pause.spec.ts`
promise: A Pause as a Company's Members meet it (#5938, ADR 0105): a Manager and an Administrator press it and lift it, for every Agent or one, and every screen says who, when and why while it stands; a Contributor and a Viewer read the line on a phone with no button and the route refuses them; the main Agent's own is an alert to the Administrators; each press and lift is a line of the Activity log.
runtime: 60 s
also guarded by: agent-pauses.test.mjs, supabase/tests/agent_pauses.sql
decision: new (#5938)

## Cases
| `agent-pause.spec.ts` "a Manager pauses every Agent with why, every screen says so until they lift it, and each is one line of the log" | stays | One press through the app's route to the Engine and back onto every screen and the log (#5938): only the whole app shows it. |
| `agent-pause.spec.ts` "an Administrator pauses one Agent on its page, the others keep their own button, and its Settings lift it" | stays | The three places that press it agree about one Agent (#5938): what stands is read by the page, the sidebar's poll and the route. |
| `agent-pause.spec.ts` "the main Agent's own Pause is an alert to the Administrators, and a Contributor and a Viewer on a phone read the line with no button" | stays | The worker, the bell and two more Roles on a phone (#5938): the lane's own worker hears it from the Engine. |
