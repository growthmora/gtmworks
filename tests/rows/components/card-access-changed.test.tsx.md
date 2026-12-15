file: `components/card-access-changed.test.tsx`
promise: A comment or an answer refused 403 `boardNotAllowed` says the person's Role changed and drops the box; one refused 404 `boardNotFound` says they are no longer a member; any other failure still says "Try again" and keeps the words, in English and Arabic (#3403).
runtime: 1 s
also guarded by: kanban-card-talk.spec.ts (the Role lowered on the page)
decision: new (#3403)
