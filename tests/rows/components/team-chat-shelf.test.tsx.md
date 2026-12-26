file: `components/team-chat-shelf.test.tsx`
promise: The shelf above a Team chat's box (#5069) shows a goal and a loop as the live read says them, and goes with them; a loop behind an active goal says it waits; whoever writes has Pause, Clear and Stop, asked once before what ends one; a Role that may not start a loop has no Resume on it and reads why; a Viewer has no button.
promise: An act that failed says so on its row and changes nothing. At 390 px the shelf starts folded, and a long Arabic goal and a long English loop stay inside it.
runtime: 5 s
also guarded by: team-chat-shelf.spec.ts
decision: new (#5069)
