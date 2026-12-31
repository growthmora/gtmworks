file: `page-loads-itself.spec.ts`
promise: A page told that a newer version serves loads itself, and its person finds what they had (#5814): the words and the file not sent yet in the box, the open tabs, the place in a long Conversation and in All conversations with the rows Show more added; a reply that runs is never cut, a Settings field not saved holds the page until it is, and a page that comes back on the old build stays.
runtime: 60 s
also guarded by: `components/page-open.test.tsx` (each thing that holds a page), `unsent-draft.spec.ts` (what the box keeps)
decision: new (#5814)

## Cases

| `page-loads-itself.spec.ts` "words and a file not sent yet are back in the box, the chat's tab too, and the page loads itself only once" | stays | New (#5814): the browser's own keeping brings both back over the load; told again of the same version, on the old build still, the page stays. |
| `page-loads-itself.spec.ts` "a reply that runs is never cut: the page loads once it ended, and the reply is whole" | stays | New (#5814): a Turn held part-way holds the page out of sight; let go, the page loads and the session's reply is drawn whole, once. |
| `page-loads-itself.spec.ts` "the place in a long Conversation is the same, and one read at its end opens at its end" | stays | New (#5814): the first turn in view and how far it is above the top are the same over the load; the person's own reload opens at the last message, as ever. |
| `page-loads-itself.spec.ts` "the place in All conversations is the same, with the rows Show more added" | stays | New (#5814): the 70 rows are read again and the list stands as far down as it did; a read lost on the way offers Try again, which reads as far. |
| `page-loads-itself.spec.ts` "a Settings field not saved holds the page, and the page loads once it is saved" | stays | New (#5814): an Agent's instructions typed and not saved hold it; saved, they do not. |
| `page-loads-itself.spec.ts` "a Team chat's reply holds the page while it runs, and a new chat's first message until its Conversation is on screen" | stays | New (#5814): each says it is busy while the Turn, or the way to the new Conversation, goes on, and lets go after. |
| `page-loads-itself.spec.ts` "answers chosen and written on a question's card, not confirmed yet, are on it after the load" | stays | New (#5814): a question's Turn waits on its person and holds no page, so its picks and words go over the load, and one Confirm sends them. |
