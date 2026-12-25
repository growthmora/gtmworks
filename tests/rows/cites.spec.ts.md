file: `cites.spec.ts`
promise: In a private Conversation and in a Team chat, at 1440 and 390 px (#5034): select words of a reply, cite and comment, reload, send, reload and go back to the words; the Engine's session holds the quote, the comment and the reference line, and the page never shows the form they travel in.
promise: A reply further back than what is loaded is read first; Copy, search, an edit and /undo keep the cite and never show its form.
runtime: 60 s
also guarded by: components/cites.test.tsx (the bar's, the comment's and the box's rules), cites.test.mjs
decision: new (#5034)
| `cites.spec.ts` "in a private chat at 1440 px: select, cite, comment, reload, send, reload and go back to the words" | stays | The whole path on a computer, with what the Engine was sent. |
| `cites.spec.ts` "in a private chat at 390 px: select, cite, comment, reload, send, reload and go back to the words" | stays | The phone's box and transcript are laid out another way. |
| `cites.spec.ts` "in a team chat at 1440 px: select, cite, comment, reload, send, reload and go back to the words" | stays | A Team chat sends and reads its messages by its own routes. |
| `cites.spec.ts` "in a team chat at 390 px: select, cite, comment, reload, send, reload and go back to the words" | stays | The Team chat's own layout on a phone. |
| `cites.spec.ts` "a cite whose reply is further back than what is loaded reads the earlier messages first, Copy and search never show its raw form, an edit and /undo keep it" | stays | Older pages, the Engine's own search and a rerun need the whole stack. |
