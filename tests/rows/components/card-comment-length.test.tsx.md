file: `components/card-comment-length.test.tsx`
promise: The Card window's comment box, answer box and Send back reason stop at 20,000 characters; a `cardTooLong` refusal says the text is longer than 20,000 characters under the box, in English and Arabic, and keeps the person's words (#1745).
runtime: 1.3 s
also guarded by: kanban-card-talk.spec.ts and kanban-card-review.spec.ts (the same boxes on the page)
decision: new (#1745)
