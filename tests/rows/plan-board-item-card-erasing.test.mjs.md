file: `plan-board-item-card-erasing.test.mjs`
promise: A checklist item turned into a Plan card (#1811)
promise, the store without its database: when its card is on a Drawer an Administrator's erasure is about to take, the change is refused 409 erasing after the board is locked, and nothing is written.
runtime: 0.1 s
also guarded by: plan-board-drawer-planner.spec.ts (the erasure case holds the request and asks through the gate)
decision: new (#1811)
