file: `components/read-aloud.test.tsx`
promise: Read aloud under a reply in a person's own Conversation (#1482): it asks for each part naming the Conversation, the reply and the part, never the words, and asks for the next while one plays; while it speaks the sender line says Reading aloud, the button is Stop and the bar above the box names the reply, and it ends by itself; Stop, in the row or the bar, pauses the sound at once, says Stopped reading aloud and gives the focus back to the reply's Read aloud; the "+" menu's Read replies aloud switch shows its line with Turn off, reads none of the replies already there, reads the next reply once the Agent's turn ends, and is the person's own (another person in the same browser has it off)
promise; with no voice engine the line says an Administrator sets it up and where, and an Administrator's links to the Agent's Advanced settings; the Egyptian Arabic words; a browser that refuses to play says so; a Card's sheet or a Team chat has no Read aloud.; one row under a reply holds Copy, then Read aloud, and the arrow keys move along it (#1477)
runtime: 6 s
also guarded by: conversation-read-aloud.spec.ts (the route and the Engine)
also guarded by, reply-speech.test.mjs (the parts)
decision: new
