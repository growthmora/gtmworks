file: `board-put.spec.ts`
promise: A reply goes from its menu to the open node on a whiteboard (#5242): the message in the person's name, what the Agent writes through gtmworks's real route under the person's own right, the card's count, the first node that waits, the agreed words kept, the link back, and all of it taken back in one press
runtime: 65 s
also guarded by: board-put.test.mjs, components/board-put.test.tsx, plugin-whiteboards.test.mjs
decision: new (#5242)

## Cases

| `board-put.spec.ts` "at ${width} in ${language}: from the reply to the open node, proposed, and taken back in one press" | stays | New (#5242): at 1440 by the keyboard and at 390 by touch, in English and Arabic: the menu, the window, the real server's write, the card, the canvas and its panel together, and 44 px targets. |
| `board-put.spec.ts` "while the Agent works on another message it waits its turn, and is sent once" | stays | New (#5242): a double press while a Turn runs reaches the Engine once, after that Turn. |
| `board-put.spec.ts` "from a Team chat a private chat of the person's own takes it, and its link opens to nobody else" | stays | New (#5242): the Team chat gets no message and no board's name, and another Member who opens the private chat's address reads that it is not theirs. |
