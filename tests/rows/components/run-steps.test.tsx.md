file: `components/run-steps.test.tsx`
promise: Under the sender line, before the bubble, a reply with one, two and four steps shows "Used N tool(s) · 41 sec" in English and "استخدم N أداة/أدوات · 41 ثانية" in Arabic with the reference's plural; pressing it opens and closes the list, says so with aria-expanded and keeps the focus, by click and by Enter and Space; each line is the tool's name and the Engine's preview with Done and its check; a failed call reads Failed in the danger colour with its alert and no check, the first line of its error under its row without opening it, cut with an ellipsis, and a failed call with no error text shows no line (#1640)
promise; a failed call's error line, since #2742, wraps inside the column and is never cut, a path breaking anywhere (#2742)
promise; the danger colour keeps WCAG AA on the chat in light and dark (#1640)
promise; a call with no reported end has no state; a reply with no steps shows no button; the length reads in seconds below a minute and in minutes and seconds after; the steps rise and their checks draw only for 700 ms after opening.
promise: (#141)
promise: A step Hermes labelled reads its label in either interface, with its state as before; pressing it (click or Enter) shows the raw line beneath and pressing again folds it, with no button look of its own (#1329).
promise: In a person's own Conversation every step opens, to what the session holds of it, read when pressed: a search to its query and links, a command to its command and terminal output, a bare call to its arguments and raw answer at once, otherwise one more press away; each Copy copies exactly its part and says so in both languages; a failed step shows its error; while it cannot be read it opens to its raw line, as #1329 drew it, and is read again when opened again (#1475); a Team chat's Step is read from the Team chat's own route, never a private Conversation's, and its fold has no Company knowledge line (#4530).
runtime: 1 s
also guarded by: run-steps.test.mjs (what is sealed)
also guarded by, supabase/tests/run_steps.sql (who reads it)
decision: new
decision, extended (#2742)
decision, extended (#4530)
