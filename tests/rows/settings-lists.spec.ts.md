file: `settings-lists.spec.ts`
promise: Settings › Members is searched, sorted by Role and filtered by Role with its count, says "Nothing matches." with Clear, and opens again in its own order; Apps are filtered to the connected or not and sorted by name in one list (#3427).
promise; a Manager's own row shows their Agents as words and set_agent_visible refuses their own row; a Manager lowered in another tab is told their Role changed and loses the controls, and a Save with no connection says so; a Member removed in another tab is said to be gone on a Save, a switch and a password link, and the row leaves (#3465).
runtime: 40 s
also guarded by: components/team-table.test.tsx, components/settings-apps.test.tsx
also guarded by, supabase/tests/member_agent_visibility.sql
decision: new (#3427, #3465)

## Cases

| `settings-lists.spec.ts` "Members are searched, sorted by Role and filtered by Role, with the count heard and one line when nothing matches" | stays | New (#3427): the bar on the real Members table, its count, the empty line and Clear, and the order not kept across a reload, which only the app's own page shows. |
| `settings-lists.spec.ts` "Apps are filtered to the connected or not and sorted by name in one list" | stays | New (#3427): the states come from the Engine (a fake one), so the connected filter and the one list by name are proved over the list the server reads. |
| `settings-lists.spec.ts` "a Manager's own row shows their Agents as words, and the database refuses them their own switch" | stays | New (#3465): the table drawn for a signed-in Manager and set_agent_visible called with their own session; the database side alone is in supabase/tests/member_agent_visibility.sql. |
| `settings-lists.spec.ts` "a Manager lowered in another tab is told their Role changed and loses the controls; a Save with no connection says so" | stays | New (#3465): two sessions and a cut connection; only the real server action and the redraw show the controls go. |
| `settings-lists.spec.ts` "a Member removed in another tab is said to be gone on a Save, a switch and a password link, and their row leaves" | stays | New (#3465): each of the three presses on a row another session removed, answered by the database and drawn again. |
