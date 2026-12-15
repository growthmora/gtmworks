file: `settings-team.spec.ts`
promise: Team, the Member × Agent table, is in Settings › Members for an Owner and a Manager (#187, #3418): a switch turned there is read by Settings again and by the second Member's sidebar, a Manager has no way to make an Invite link and no add, the Owner adds a Person from another Company they administer with a Role and Agents and no link, a Person outside the Administrator's Companies is not offered, and a Contributor and a Viewer read the Members with no table.
promise: (#187, #950, #952, #3418)
runtime: —
also guarded by: components/add-member-section.test.tsx (the add form)
also guarded by; components/team-table.test.tsx and components/team-table-names.test.tsx (the table itself)
also guarded by; supabase/tests/member_agent_visibility.sql and add_company_members.sql (the table's rows for every Role, and the add's rows and refusals)
also guarded by; route-permissions.test.mjs (the actions' Roles)
decision: new, moved from team-dialog.spec.ts (#3418): the account menu's Team dialog is gone, and Members is the table's one place

## Cases

| `settings-team.spec.ts` "the Owner turns a switch in Settings › Members: Settings reads it again and the second Member sees that Agent in the sidebar" | stays | A journey across pages and Roles: each switch raises its shown or hidden toast (#169), the change is the one Settings reads again, and the second Member finds the Agent in their own sidebar. |
| `settings-team.spec.ts` "the Owner adds a Person from another Company they administer, with a Role and an Agent and no link" | stays | A journey through the server and the database: the offered People and their Company, the add with Role and Agent, the table drawn again, the Member and their Agent, the Company log row, and no link made. |
| `settings-team.spec.ts` "a Manager holds the Team table and can turn a switch, and makes no Invite link" | stays | What a Role may do through the server: a Manager reads the table and turns a switch, and is offered no way to make a link and no add. |
| `settings-team.spec.ts` "a Contributor and a Viewer read the Members with no Team table" | stays | What a Role sees: a signed-in Contributor and Viewer read the Members list and have no table and no switch. |
