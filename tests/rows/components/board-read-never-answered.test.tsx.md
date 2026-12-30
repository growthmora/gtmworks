file: `components/board-read-never-answered.test.tsx`
promise: A read of the Kanban board, of every board at once or of an open Task that is never answered is let go after 60 seconds and asked again after the usual pause, and its answer landing late changes nothing (#5015)
promise, a Task's Worker log: a read never answered says the log was not read, and Refresh can be pressed again.
runtime: 1 s
also guarded by: components/board-read-order.test.tsx (an older answer that lands after a newer one)
decision: new (#5015)
