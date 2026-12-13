file: `components/board-orchestration.test.tsx`
promise: The board's orchestration settings' reads and changes in the browser, every request held and answered in the order the test chooses (#2474, #2984): a read on its way when a change begins answers from before it and is dropped, so the person's change stays drawn (the store ADR's cut, through lib/read-order.ts; it fails on the dialog before #3073); a change whose write and whose read after it both failed is drawn as not confirmed, a switch mixed and an Agent choice with none chosen, each saying it cannot be trusted, until a read succeeds and draws what the Engine holds
runtime: 1 s
also guarded by: kanban-orchestration.spec.ts (the dialog through the app)
decision: new (#2984)
