file: `components/member-change-log.test.tsx`
promise: The Members' change log the server could not read says so, and only one read with nothing in it says no change is recorded yet.
promise: (#1351)
promise: A log cut to its newest says how many changes there are and links to the Activity log, which holds every one; a whole one says nothing more.
runtime: 1 s
also guarded by: app.spec.ts (the change log in Settings › Members)
decision: new
