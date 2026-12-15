file: `settings-lists.spec.ts`
promise: Settings › Members is searched, sorted by Role and filtered by Role with its count, says "Nothing matches." with Clear, and opens again in its own order; Apps are filtered to the connected or not and sorted by name in one list (#3427).
promise; a Manager's own row shows their Agents as words and set_agent_visible refuses their own row; a Manager lowered in another tab is told their Role changed and loses the controls, and a Save with no connection says so; a Member removed in another tab is said to be gone on a Save, a switch and a password link, and the row leaves (#3465).
runtime: 40 s
also guarded by: components/team-table.test.tsx, components/settings-apps.test.tsx
also guarded by, supabase/tests/member_agent_visibility.sql
decision: new (#3427, #3465)
