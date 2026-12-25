file: `conversation-read-aloud.spec.ts`
promise: A reply read aloud (#1482) on the fake Engine: Read aloud sends the Conversation, the reply and the part, and the Engine's own speech route is sent the reply's words read from its session; the sound plays as the Engine answered it with no-store, the status shows while it speaks, Stop pauses it at once and gives the focus back, and it ends by itself; no sound is stored; only the Conversation's own person hears its replies (another Member finds nothing, a Viewer is refused, a signed-out request is refused)
promise, and a part or reply the session does not hold is missing; with no voice engine (the shipped image's refusal) the line takes the Administrator to the Agent's Advanced settings and nothing plays; with Read replies aloud on, the next reply is spoken once its turn ends, none already there, and the switch is kept after a reload.
runtime: 40 s
also guarded by: components/read-aloud.test.tsx (the screen's states)
also guarded by, reply-speech.test.mjs (the parts)
also guarded by, hermes-voice.test.mjs (the Engine's refusal)
decision: new

## Cases

| `conversation-read-aloud.spec.ts` "a reply is spoken by the Engine's speech route, Stop ends it at once, and nothing of it is kept" | stays | Only a real browser on the real route proves the whole path: the page names the Conversation, the reply and the part, the server reads the words from the Engine's session and the Engine's own speech route is sent them, the answer is no-store, the status shows while the sound plays, Stop pauses it at once and gives the focus back, a second reading ends by itself, and storage holds no new object. |
| `conversation-read-aloud.spec.ts` "only the Conversation's own person hears its replies" | stays | Who may hear a reply is the server's: another Member finds nothing, a Viewer is refused, a signed-out request is refused, a part or reply the session does not hold is missing, and so are the Agent's interim words; the oldest reply of a session past 1,000 messages is found page by page as the thread finds it. All through the signed-in session against the database. |
| `conversation-read-aloud.spec.ts` "with no voice engine, Read aloud says who sets it up and where" | stays | The shipped image's refusal travels from the Engine through the route to the page: the line takes the Company's Administrator to the Agent's Advanced settings and nothing plays. The wording for someone else is `components/read-aloud.test.tsx`'s. |
| `conversation-read-aloud.spec.ts` "with Read replies aloud on, the next reply is spoken when it ends, and none already there" | stays | A real send and a real turn on the fake Engine: with the switch on, the new reply alone is sent to the speech route once its turn ends, and the switch is still on for the person after a reload. Changed (#4679): a Turn that ends with nothing to say speaks neither the marker nor the reply before it again. |
