file: `components/team-table-names.test.tsx`
promise: A Team table with more Agents than fit, scrolled to its last Agent in Settings, in English and Arabic, keeps every Member's name beside its switches and the names column at the panel's edge; the column is opaque in light and dark, with a hairline only while scrolled; a long name ends in an ellipsis with its full title, the column takes at most a third of a phone panel and a name that fits is never cut; a switch reached by Shift+Tab under the column is scrolled out beside it, its name unchanged; a password link that does not fit beside a name in a narrow panel moves under it, at any window width, and stays beside it in a wide one.
promise: (#1457)
runtime: 4 s
also guarded by: settings-team.spec.ts (the same table on the app)
decision: new (#1457)
decision, extended (#3418): the Team dialog is gone, and Settings is the table's one place
