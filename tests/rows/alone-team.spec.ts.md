file: `alone-team.spec.ts`
promise: A Company worked alone shows no channels, Member permissions or per-member agents and keeps the Activity log; the first Person who joins with an Invite link makes it a team with every earlier Conversation, Card and log row unchanged.
promise: (#10, #953)
runtime: —
also guarded by: supabase/tests/alone_team.sql (the switch and its refusal in the database)
decision: keep (#218, case by case above)

## Cases

| `alone-team.spec.ts` "alone: the sidebar has no channels and keeps the log; settings has no members, permissions or per-member agents" | stays | A journey across pages drawn by the server from the Company's work mode in the database: alone, Home's sidebar has no channels and keeps the Activity log, Settings has the Invite link button but no Members, permissions or per-member switches, its Agents section has no switches, and the old members address opens Settings. |
| `alone-team.spec.ts` "the first Person who joins with an Invite link makes the Company a team and every earlier Conversation, Card and log row is unchanged" | stays | Sign-in: the first Person joins through a real Invite link, which makes the Company a team in the database; the Owner then sees Members and still no Channels group (#922), and every earlier Conversation, Card and log row is unchanged. |
