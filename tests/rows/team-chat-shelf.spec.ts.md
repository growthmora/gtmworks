file: `team-chat-shelf.spec.ts`
promise: A goal and a loop set in a Team chat (#5069) are on every Member's screen with no reload, are paused, cleared and stopped by a Member who did not set them, and are kept nowhere in gtmworks; the server refuses a Viewer and a Role that may not start a loop. A Stop holds both until someone resumes, a Member's message in between is answered, and no word of the Engine's instructions is on the page, in the live read or after a reload.
promise: On a phone the shelf starts folded with the box and the last message on screen; with an Engine that is away or runs an earlier plugin the chat opens, and an act says what happened.
runtime: 60 s
also guarded by: components/team-chat-shelf.test.tsx, team-chat-shelf.test.mjs, conversation-turns-team-shelf.test.mjs
decision: new (#5069)
| `team-chat-shelf.spec.ts` "a goal one Member sets shows to another with no reload; either pauses, clears and stops what the other set, a Role that may not start a loop cannot resume it, and a Viewer has no button" | stays | Four signed-in people on one live read, the server's Roles and the whole database at once. |
| `team-chat-shelf.spec.ts` "Stop is Stop: no Turn of a goal or a loop begins behind it until someone resumes, a Member's message in between is answered, and each such Turn is one line" | stays | The Engine begins Turns by itself behind the page, and what the page was sent is read whole. |
| `team-chat-shelf.spec.ts` "on a phone the shelf starts folded with the box and the last message on screen, whatever the goal's length; an Engine that is away or needs its update leaves the chat open and an act says so" | stays | The whole page's height on a phone, and an Engine that goes away under it. |
