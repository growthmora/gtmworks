file: `components/settings-subagent-routing.test.tsx`
promise: Settings › Providers' "Send sub-tasks to" row whose read is never answered, or stops before its body ends, says it could not be read, and the late answer changes nothing (#5060)
promise: A read a slow Engine still answers inside the limit is waited for, and names the backend in use (#5060)
runtime: 1 s
also guarded by: settings-surfaces.spec.ts (the route and the row against the running app)
decision: new (#5060)
