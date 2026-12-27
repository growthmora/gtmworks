file: `plugin-whiteboard-permissions.test.mjs`
promise: Which Run is a picked Routine's, as gtmworks's plugin tells it and gtmworks's own route answers it (#5427, ADR 0100): the print of what a Routine runs changes with its words, Skills, script, delivery and what it starts after, and not with its name, its schedule or an update of gtmworks's own script; a sub-agent is its Run's; a chat, a Team chat, a Task, a webhook's Run, a Run with words from outside and the Run API say no Routine; a Routine that changed is refused, in the middle of a Run too; nothing is deleted, archived, renamed, tidied or agreed to; and with gtmworks away the call is refused.
runtime: 1 s
also guarded by: supabase/tests/whiteboard_permissions.sql (whether a permission stands), whiteboard-permissions.spec.ts (the real route and database), docs/engine-probes/whiteboards.md B8 (the pinned Engine)
decision: new (#5427)
