file: `components/tap-overlaps.test.tsx`
promise: The tap-overlap measure used by the phone checks counts what really overlaps: a fixed footer over a list item, an absolute child escaping a parent that clips, a target overflowing a box clipped on the other axis, and nothing for an item its list cuts off.
promise: (moved from tap-overlaps.spec.ts, #218)
runtime: 0.02 s
also guarded by: —
decision: new
