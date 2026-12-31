file: `components/device-app-switch.test.tsx`
promise: The Device app's switch in Settings › Your account (#5783): off on a browser that never pressed it, on where the app is on, and turned off it stays on the page and keeps nothing.
runtime: —
also guarded by: device-app.spec.ts (turned on, it opens the app)
decision: new (#5783)
