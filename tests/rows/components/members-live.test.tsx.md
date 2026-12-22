file: `components/members-live.test.tsx`
promise: While the Members page is open and its tab visible, its poll draws the table again when a Member or pending link changes (a hidden tab asks nothing, #4013), and tells the Administrator who made a link that its Person joined, once. (#3993)
runtime: 1 s
also guarded by: invite-link.spec.ts (an open Members table shows a join without a reload and the maker's toast)
also guarded by; supabase/tests/invite_links.sql (invite_link_joins returns the maker's own used links)
decision: new (#3993)
