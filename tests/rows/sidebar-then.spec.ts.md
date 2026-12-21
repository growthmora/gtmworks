file: `sidebar-then.spec.ts`
promise: Group by Agent then Day draws each Agent's inner day groups under it, folds one inner group, keeps the fold on the server, and a reload shows the same groups and fold (#3910).
runtime: 1 min
also guarded by: components/sidebar-then.test.tsx (the inner groups, fold chevron and view in the component)
also guarded by, sidebar.test.mjs (every pair of second groups, with Pinned on top)
also guarded by, sidebar-view-route.test.mjs (the stored view keeps Then by and its folds)
decision: new (#3910)

## Cases

| `sidebar-then.spec.ts` "Agent then Day draws the inner day groups, folds one inner group, and a reload shows the same" | stays | New (#3910): By Agent then Day puts Today and Yesterday under Lead and Today under Mira, Pinned on top; folding Lead's Today leaves its header and the other inner groups, the server holds `folded: ["agent:<lead>>today"]`, and a reload keeps the same groups, rows and fold and shows the menu checked. |
