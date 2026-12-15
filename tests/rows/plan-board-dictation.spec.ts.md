file: `plan-board-dictation.spec.ts`
promise: A Plan board's text boxes take dictation (#3421)
promise, with the Add-on on each lane's database through its own role and the fake Hermes as the Company's Engine, a fake microphone in the browser.
promise: In the browser: Ctrl+Shift+Space starts and stops a recording in the comment box that holds the focus, the microphone beside the description box does the same, and the Engine's words land in the box, one recording sent each time; with no speech provider the box says so, to the Owner with where to choose one; one who may not write in a box (a board's Observer, for a description) is refused before the Engine is asked.
runtime: 1 min
also guarded by: dictation.spec.ts (the Conversation's dictation, the same Engine route)
decision: new (#3421)

## Cases
| `plan-board-dictation.spec.ts` "a Member dictates a comment with Ctrl+Shift+Space and a description with the microphone, through the gate to the Engine" | stays | The recording is the browser's own microphone and MediaRecorder, sent through the gate to the fake Engine. |
| `plan-board-dictation.spec.ts` "with no speech provider the box says so, and one who may not write in a box is refused its dictation" | stays | The Engine's refusal and the Add-on's answer on who may write reach the page through the real gate. |
