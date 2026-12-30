file: `components/card-comment-at-once.test.tsx`
promise: A comment on a Task is drawn as it is sent, under the reader's name and counted; its box is empty and keeps the keyboard, so the words typed right after Enter are all kept, a second comment goes after the first in order, and each is there once when the Task is read again (#5323).
promise: Escape right after Enter closes the window; a refusal that comes after is said by the page, and the words, with any typed since, wait in the browser for the Task's box (#5323).
promise: A refused comment is taken away, its reason is said in sight, and its words are back in the box, before any typed since (#5323).
promise: On a Task stopped on a question only the first comment is sent as the answer, and a comment refused on one Task leaves the one on its way on another where it is (#5323).
runtime: 4 s
also guarded by: card-drafts.test.tsx (words kept until they are answered), kanban-card-talk.spec.ts (a comment through the real route and Engine)
decision: new (#5323)
