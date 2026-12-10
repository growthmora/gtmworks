file: `components/agent-activity.test.tsx`
promise: The details' "Working now" row follows the sidebar's poll as the details' head does (#1606): drawn with the server's start and teammate note while working, gone once the Agent turns idle with the rest of Activity kept (or the empty line when nothing else)
promise, back without the old start or owner when a new Run begins, and never shown while the Agent waits on the reader.
runtime: 1.7 s
also guarded by: agent-details-working-now.spec.ts (the row against a real Turn on the app)
decision: new (#1606)
