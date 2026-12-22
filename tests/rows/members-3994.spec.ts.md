file: `members-3994.spec.ts`
promise: Members is in the main menu, found by "people", "team", "members" and a Member's name, every Role says what it may do, an Agent's page names who sees it, a removed person is told so at 390 and 1440 and can sign out, an Agent hidden while its chat is open tells the person and its address is not found, a former Member recovers their own account with a new invite, and Your account logs out this device alone (#3994).
runtime: 30 s
also guarded by: components/agent-seers-section.test.tsx (who sees an Agent)
also guarded by: components/team-table.test.tsx (a Role's description)
also guarded by: components/sidebar-nav.test.tsx (Members in More)
also guarded by: components/sidebar-live.test.tsx (an Agent hidden while its chat is open)
also guarded by; supabase/tests/member_presence_recovery.sql (the rows: recovery, active elsewhere, another Person, removed Company, hidden Agent)
decision: new (#3994)

## Cases

| `members-3994.spec.ts` "Members is in the main menu, found by people, team, members and a Member's name, and every Role says what it may do" | stays | A journey across the rail's More, the command search, Settings › Members' Role descriptions and a Member's own Home role line. |
| `members-3994.spec.ts` "an Agent's page names the Members who see it, to those allowed to manage access" | stays | The Agent's Settings page names the Members who see it for an Administrator, and a Contributor sees no such names. |
| `members-3994.spec.ts` "a person removed from the Company is told so at 390 and 1440, and can sign out" | stays | A removed Member's reload lands on the removed page at both widths, and its Log out button signs them out. |
| `members-3994.spec.ts` "an Agent hidden while its chat is open tells the person they no longer have access, and its address is not found" | stays | The sidebar's poll finds the hidden Agent, keeps the open chat with its notice, and the hidden address stays not found. |
| `members-3994.spec.ts` "a former Member with a new invite recovers their own account and keeps one identity" | stays | The Invite link made for a removed Member lets them set a new password, restores the same Person, and signs them in with it. |
| `members-3994.spec.ts` "Your account logs out this device alone, beside logging out of all devices" | stays | Log out ends this browser's session while another browser stays signed in; Log out of all is beside it. |
