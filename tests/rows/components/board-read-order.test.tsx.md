file: `components/board-read-order.test.tsx`
promise: A read of the Kanban board asked before a move and landing after the move's answer does not put the Task back (#4210)
promise, the board's read in the browser with its answers landed in the test's order: the older answer is not drawn, and the board is read again.
runtime: 1 s
also guarded by: components/board-not-member.test.tsx (a write's answer after the person was removed)
decision: new (#4210)
