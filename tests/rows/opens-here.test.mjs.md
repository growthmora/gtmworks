file: `opens-here.test.mjs`
promise: One rule decides whether a press opens its link here, in this tab (#1513): a left press with no meta, ctrl, shift or alt on an anchor with no `target` other than empty or `_self` and no `download`; with no anchor only the press is judged, and a prevented press still opens here because the helper judges where a press opens, not whether it was already handled.
runtime: 0.1 s
also guarded by: components/board-head.test.tsx (an alt-press leaves a board Card to the browser)
decision: new
