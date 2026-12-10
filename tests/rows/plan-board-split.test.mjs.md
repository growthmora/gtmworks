file: `plan-board-split.test.mjs`
promise: The Drawer, the Planner and the split screen's rules as the store keeps them (#1394, spec #1365 stories 83 to 85): a layout is open panels from the Drawer, the Planner and the board, at least one and none twice, in that order, with the Drawer's and the Planner's widths whole pixels from 240 to 960, and anything else in it refused; a Planner's stretch is two instants, the second after the first and at most eight days on; a Company Viewer, a visitor and a guest have no Drawer, a Member and an Administrator have one.
runtime: 0.2 s
also guarded by: plan-board-drawer-planner.spec.ts (the same rules through the gate)
decision: new (#1394)
