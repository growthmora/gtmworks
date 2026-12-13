file: `components/agent-activity.test.tsx`
promise: The details' "Working now" row follows the sidebar's poll as the details' head does (#1606): drawn with the server's start and teammate note while working, gone once the Agent turns idle with the rest of Activity kept (or the empty line when nothing else)
promise, back without the old start or owner when a new Run begins, and never shown while the Agent waits on the reader.
promise: A Run the open chat sees waiting on the Engine's usage-limit retry says "Waiting on a usage limit" in the details' row and the sidebar tile's name, and "Working now" again once it goes on.
promise: (#3194)
runtime: 1.7 s
also guarded by: agent-details-working-now.spec.ts (the row against a real Turn on the app)
decision: new (#1606)
decision, extended (#3194)
