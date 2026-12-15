file: `plan-board-drawer-gone.spec.ts`
promise: The migration that ends the Drawer, the Planner and the split screen, run in the lane's real database as the Add-on runs it: every Drawer card is kept on a board its owner reads ("From my Drawer"), an empty Drawer goes, nothing else of the person's is lost, a person with no Drawer is left as they were, and the Drawer's column, Focus time, the saved layout and the Planner's weekends are gone (#3420).
runtime: 10 s
also guarded by: register.test.mjs (the dropped table off the register)
decision: new (#3420)
