file: `components/agent-parts-recover.test.tsx`
promise: One press on Make the webhook makes one, and an act with no answer says it may be done over the list read again (`app/agent-webhooks.tsx`, #4222)
promise: Quick commands and Routines that could not be read have Try again (`app/agent-quick-commands.tsx`, `app/agent-routines.tsx`, #4222)
promise: A Routine whose answer was lost says it may be made and the list is read again, so a second one is not invited (#4222)
runtime: 2 s
also guarded by: webhooks.test.mjs (a name in use), agent-webhooks.spec.ts, agent-details-routines.spec.ts and agent-quick-commands.spec.ts (the parts against the running app)
decision: new (#4222)
