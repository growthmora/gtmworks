file: `components/team-table-names.test.tsx`
promise: A Team table with nine Agents, in Settings at a phone's width and a desktop's, scrolls nothing sideways: every Agent's switch is on screen beside its name, in its Member's block; a long name ends in an ellipsis with its full title and one that fits is never cut; a password link stays in the panel and leaves the name its room; the Role's controls and the question before a removal stay in the Member's line, off the switches.
promise: (#1457, #4078)
runtime: 4 s
also guarded by: settings-team.spec.ts (the same table on the app)
decision: new (#1457)
decision, extended (#3418): the Team dialog is gone, and Settings is the table's one place
decision, extended (#4078): a Member is a block with their Agents under them, so the scrolled table's names column, its edge and its focus rule went with the sideways scroll they were for
