file: `plugin-learning.test.mjs`
promise: Every Agent learns by itself in the Engine too (#1483, ADR 0046): the main Agent's settings tool refuses either write approval as a setting the Engine holds for every Agent and knows no learning mode, opening no profile, and the profile its make tool starts is given neither approval when the main Agent's profile holds both on.
promise: Proved red by taking both approvals off the plugin's held list.
runtime: 0.3 s
also guarded by: company-settings-apply.spec.ts (a new Agent on the app, through the fake Engine)
also guarded by; agent-toolsets.test.mjs (the managed configuration holds both off)
decision: new
