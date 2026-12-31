file: `components/run-steps.test.tsx`
promise: Under the sender line, before the bubble, a reply's line says what was done; pressing it opens and closes its card, says so with aria-expanded and keeps the focus, by click and by Enter and Space; each row is the call in words and its subject, and "Failed" the only state said, its error once it is opened, wrapped inside the column (#141, #1640, #5660)
promise; the danger colour keeps WCAG AA on the chat (#1640)
promise; a call with no reported end has no state; a reply with no steps shows no button.
promise: A step Hermes labelled reads its label, what it says already not said again; pressing it (click or Enter) shows the raw line beneath and pressing again folds it (#1329).
promise: In a person's own Conversation every step opens, to what the session holds of it, read when pressed: a search to its query and links, a command to its command and terminal output, a bare call to its arguments and raw answer at once, otherwise one more press away; each Copy copies exactly its part and says so; a failed step shows its error; while it cannot be read it opens to its raw line, as #1329 drew it, and is read again when opened again; the Team chat's steps read nothing (#1475).
runtime: 1 s
also guarded by: run-steps.test.mjs (what is sealed)
also guarded by, supabase/tests/run_steps.sql (who reads it)
decision: new
decision, extended (#2742)
decision, rewritten (#5660)
