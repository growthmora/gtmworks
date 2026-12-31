file: `components/device-router.test.tsx`
promise: The Device app's router (#5783): a second refresh before the first is drawn is not lost, and a refresh while a page is being opened asks for that page again and keeps its place in the browser's history; a component's own change of the address asks for nothing and scrolls nothing.
runtime: —
also guarded by: device-app.spec.ts and the specs of tests/doors.ts (the router under the whole app)
decision: new (#5783)
