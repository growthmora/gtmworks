file: `agent-groups.spec.ts`
promise: An Agent's page in groups (#615): Identity, How it works, Thinking, Personality and context (#3707), Voice, Tools and skills and Quick commands (#3707) in that order (with Conversations after Voice for a Manager and up, #1470)
promise, no Good morning row on the main Agent's page (a Routine since #1030)
promise, and More closed until opened with the voice's speed, Pause and Delete.
promise: The Owner changes one control of each group and the speed, saves once with the bar, and the Engine's profile and the reopened page hold them, with no job made; More opens from the keyboard, Pause asks first (#5938), the main Agent cannot be deleted and Delete asks for the exact name; a Manager saves the speed, with Pause and no Delete; a Viewer on a phone opens More with a tap, reads every group and the speed with no control, nothing is wider than the phone, and the route refuses their save; in Arabic the groups read in the catalogue's words, right to left.
runtime: 40 s
also guarded by: components/agent-voice.test.tsx
also guarded by, settings-overlay.spec.ts
decision: new (#615)

## Cases
| `agent-groups.spec.ts` "the Owner finds every control in its group, changes one of each, saves once, and the reopened page and the Engine hold them" | stays | One save through the app's route to the Agent's own Engine profile (#615): only the whole app shows every group's change kept and read back after a reload. |
| `agent-groups.spec.ts` "More opens from the keyboard; Pause asks first, the main Agent cannot be deleted, and Delete asks for the name" | stays | The page the server draws for the Owner across two Agents (#615): the main mark, read from the database, decides whether Delete is offered, and the typed-name confirmation is checked against the row that stays. |
| `agent-groups.spec.ts` "a Manager changes the speed in More and has Pause but no Delete" | stays | What a Role may do through the server (#615): a signed-in Manager's save reaches the Engine, and the Owner's controls are not drawn for them. |
| `agent-groups.spec.ts` "a Viewer on a phone opens More with a tap and reads every group with no control" | stays | A Role's page on a touch phone (#615): the Viewer is drawn no control, the page fits the phone's width, and the route refuses their request. |
| `agent-groups.spec.ts` "in Arabic the groups and More are named in the catalogue's words, right to left" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
