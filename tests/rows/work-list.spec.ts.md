file: `work-list.spec.ts`
promise: From a chat, a whiteboard or a Plan board opened lately is reached with one press by the list beside Work, the Plan board is not loaded on the way to a whiteboard, and a page only opened asks for no board (#5147).
promise: The list holds only boards this person opened and may still see, a Viewer's too, none of another person on the same browser, and nothing of the Plan board while it is off (#5147).
promise: A touch screen has no list (#5147).
runtime: 1 min
also guarded by: components/work-list.test.tsx (the list's timing, keys, closing and place)
decision: new (#5147)

## Cases

| `work-list.spec.ts` "from a chat a whiteboard and a Plan board opened lately are one press away, and the Plan board is not loaded on the way to the whiteboard" | stays | New (#5147): both reads through their real routes, asked for as the pointer comes; the requests to the Plan board counted; a board opened inside the Plan board on screen; the keyboard. |
| `work-list.spec.ts` "the list holds only what the person opened and may still see, a Viewer's too, and nothing of the Plan board while it is off" | stays | New (#5147): a Viewer's four shared boards, then one archived, one deleted and one made private; another person signed in on that browser; the Add-on turned off. |
| `work-list.spec.ts` "a touch screen has no list: a tap on Work goes to Work, whose head has the three places" | stays | New (#5147): a tablet at 1024 and a phone at 390. |
