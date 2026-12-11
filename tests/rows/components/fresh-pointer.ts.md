file: `components/fresh-pointer.ts`
promise: component setup: each component test starts with the pointer just outside the window, so nothing a test draws is pointed at where another file's test left the pointer (#2713)
runtime: —
also guarded by: components/fresh-pointer.test.tsx
decision: helper
decision, new (#2713)
