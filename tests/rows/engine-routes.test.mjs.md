file: `engine-routes.test.mjs`
promise: Every route a fake Engine is asked for reaches the run's log once, and the teardown's check passes on a run that only read the board and fails naming the delete when a fake was asked for the Engine's delete of a task, the log going with it (spec #831, #842), unless the spec that asked allowed it for an Administrator's or a Manager's delete for good, which the Engine answers `{deleted:true,task_id}` or 404 `task <id> not found` (#2161).
runtime: 0.2 s
also guarded by: offline-teardown.ts (the check at the end of the whole browser suite)
decision: new (#842)
