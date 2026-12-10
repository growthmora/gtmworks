file: `hermes-session-steps.test.mjs`
promise: A conversation's steps read from its Hermes session on the fake Engine server (#346): each turn's tool calls in order, done or failed once its result is in the session, else started, and the turn's length; a tool the Engine could not run because the work sandbox is down is one failed step that says sandbox (#398)
promise; a session Hermes does not know, or one under another profile, is missing, a refused key refused, a forbidden address never called; a preview holding a path, a key or the Engine's name is dropped and a tool naming the Engine is no step; a long session is read page by page.
promise: A create through the Engine's scheduling tool (`cronjob_manage`) carries the Routine it made, its name and schedule, and a list, a failed create or one still running carries none (#205).
promise: A call of gtmworks's routine tool (`gtmworks_add_routine`)
promise, directly or through the bridge, that answers `success: true` with the Routine and a profile carries the Routine's name, schedule and the profile it was put on; a refused call or one naming no valid profile carries none (#1885).
promise: A create through the Engine's Kanban tool (`kanban_create`) whose result is the Engine's `ok` naming the task carries the Card it made, its id, its title and the profile it was given to, and a failed create, one still running, one naming no task id, or another Kanban tool carries none (#844).
promise: A finished step carries Hermes's label from the read's `tool_call_labels` (#1329)
promise, a bridge call's each in order; a direct call's read carries none and its step keeps its name; a label that names another tool is not taken; a bridge call that failed as a whole reads failed for each call it carried, as it did live.
promise: A turn's steps carry what they open to only when asked, never on a page: each call's arguments, its answer, a failed one's error, a bridge call's each its own, and the time from its call to its answer (#1475).
promise: A failed step carries the first line of the Engine's error so its row says why without opening, and a failed one with no error text carries none (#1640).
promise: A make call carries the Agent it made, its profile and the Apps it was given, for the reply's card; a refusal or an answer naming no Agent's own profile carries none (#1548).
runtime: 0.1 s
also guarded by: chat-steps.spec.ts (the steps on screen)
also guarded by, work-sandbox-down.spec.ts (the sandbox line under a reply)
decision: new
