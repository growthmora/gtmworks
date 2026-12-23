file: `agent-rename-conversations-migration.mjs`
promise: Replays the Agent rename Conversations migration (#4165): a Conversation still linked to its Agent takes the Agent's present name, a removed Agent's Conversation keeps its name, and `last_message_at` and the read mark stay unchanged.
runtime: —
also guarded by: supabase/tests/agent_rename.sql (the rename writes its Conversations and leaves other Agents' and removed ones alone)
also guarded by; supabase/migrations/20270805041650_agent_rename_conversations.verify.sql (the schema clause and no stale Conversation name)
decision: new (#4165)
