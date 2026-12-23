file: `components/shell-providers-streaming.test.tsx`
promise: A part of a page still streaming in is drawn once, whatever the Company's layout and its Shell draw around it: none of their fifteen providers, the frame among them, hands down a changed context as the page hydrates or as its read lands (#4182).
promise: A provider added to `app/shell.tsx` or the Company's layout and not to the test's list fails it, so the next one is held before its merge.
runtime: 0.6 s
also guarded by: `callable-agents-streaming.test.tsx`, `conversation-labels-streaming.test.tsx` and `projects-streaming.test.tsx`, each for its own provider's readers
decision: new (#4182)
