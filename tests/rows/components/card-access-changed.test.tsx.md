file: `components/card-access-changed.test.tsx`
promise: A comment or an answer refused 403 `boardNotAllowed` says the person's Role changed and drops the box; one refused 404 `boardNotFound` says they are no longer a member; any other failure, a signed-out tab's 401 included, still says "Try again" and keeps the words, and a refused Continue says it failed, in English and Arabic (#3403).
promise, an answer refused that way leaves Continue to a Card that then stops on a failure (#3403).
runtime: 1 s
also guarded by: kanban-card-talk.spec.ts (the Role lowered on the page)
decision: new (#3403)
