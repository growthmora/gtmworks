file: `conversation-follow.spec.ts`
promise: A private Conversation follows its end while its person has not scrolled away from it (#1574): four messages of thirty lines each, typed into the box so it takes the view's height, and the replies the fake Engine writes with them, leave the transcript at its end as the words are typed and after every reply, though its own size changes after the page last drew it; scrolled up by more than 80 px after three exchanges, a landing reply leaves the person where they are with Scroll to bottom shown, and pressing it follows the reply after that again.
runtime: 30 s
also guarded by: components/conversation-moves.test.tsx (the transcript kept at its end as its view and content change size, and a person scrolled up left where they are)
decision: new (#1574)

## Cases

| `conversation-follow.spec.ts` "four messages of thirty lines each, and their replies, leave the transcript at its end every time, though its person never scrolled" | stays | New (#1574): the journey the issue measured, at 1440×900 on the fake Engine, with the distance from the transcript's end read as the words are typed and after every reply; it is red without the fix, whose numbers the pull request records. |
| `conversation-follow.spec.ts` "scrolled up after a reply, the next reply leaves the person where they are with Scroll to bottom shown, and pressing it follows the reply after that" | stays | New (#1574): after three exchanges the person's own scroll up is theirs — the landing reply moves nothing, the button shows — and Scroll to bottom takes the end back, which the reply after it is followed to. |
