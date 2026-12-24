file: `plan-board-workspace-export.test.mjs`
promise: The workspace's export reads its boards a few at a time, in the order the store lists them, leaving out a board refused to the Administrator between the list and its read and failing on any other error; and no Plan board store keeps its own copy of whether the asking person reads a board (#2861).
promise: A board's export holds all of its activity, however long.
runtime: 0.2 s
also guarded by: plan-board-home.spec.ts (the workspace export through the gate)
decision: new (#2861)
