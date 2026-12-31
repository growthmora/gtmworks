file: `agent-work-seen.spec.ts`
promise: In a private Conversation and in a Team chat an Agent's calls and thoughts are on screen as they happen with no press, the newest eight at most, through a reload, and fold to one line as the Turn ends, which opens to every one (#5811)
promise; a reader at the end stays there at every frame through the fold, one who scrolled up keeps the same words at the same place, even where the chat grew shorter than their place, and so does one inside the words of the reply.
runtime: 40 s
also guarded by: components/turn-work.test.tsx, components/held-work.test.tsx (what the card draws, and the place)
decision: new (#5811)

## Cases

| `agent-work-seen.spec.ts` "in a private Conversation an Agent's calls and thoughts are seen as they happen, through a reload, and fold to one line that a reader at the end stays under" | stays | Only a real page has the card's height, the browser's own scroll anchoring and its clamp on a chat that grew shorter; the Turn comes over the Engine's own wire. |
| `agent-work-seen.spec.ts` "in a private Conversation a reader who scrolled up keeps the same words at the same place as the rows fold" | stays | Only a real page has the card's height, the browser's own scroll anchoring and its clamp on a chat that grew shorter; the Turn comes over the Engine's own wire. |
| `agent-work-seen.spec.ts` "in a Team chat an Agent's calls and thoughts are seen as they happen, through a reload, and fold to one line that a reader at the end stays under" | stays | Only a real page has the card's height, the browser's own scroll anchoring and its clamp on a chat that grew shorter; the Turn comes over the Engine's own wire. |
| `agent-work-seen.spec.ts` "in a Team chat a reader who scrolled up keeps the same words at the same place as the rows fold" | stays | Only a real page has the card's height, the browser's own scroll anchoring and its clamp on a chat that grew shorter; the Turn comes over the Engine's own wire. |
| `agent-work-seen.spec.ts` "a reader inside the words of a reply keeps them where they are as the rows above fold with the end of the Turn" | stays | Only a real page has the card's height, the browser's own scroll anchoring and its clamp on a chat that grew shorter; the Turn comes over the Engine's own wire. |
