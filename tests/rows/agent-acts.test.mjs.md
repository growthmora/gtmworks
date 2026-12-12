file: `agent-acts.test.mjs`
promise: #1134 (spec #1124) against the Hermes wire fake: gtmworks reads the plugin's record of the acts a Turn carried out and asks the database to write the Activity log row naming the Administrator, once by the plugin's own id — an Agent's setting changed, an Agent given its Apps, a Routine put on it (#1352)
promise, an Agent removed (#1136, the reader says which Agent left, for the live read to tell the page).
promise: The slow check writes an act no Turn saw, a reader behind the newest page pages through all of them by the plugin's own cursor, and an act whose Agent was made before its row was adopted is written after the Agent is added.
promise: An Agent's own save (#1568)
promise, kept on that Agent's own profile with no person, is written under the Agent once by the live read of that profile's session, never by another session's or another profile's read, and the slow check reads the main Agent's and every Agent's profile for them, each from where its last read stopped.
promise: #1547: a Routine the main Agent sent to the team chat is written as its routine_created row, then its delivery act (`local` to `bot-chat`) as Settings' routine_team_chat_on row (record_main_agent_routine_team_chat)
promise; a delivery act of any other shape is passed over.
promise: (#2593) A give act the make tool kept is written as made by the main Agent, any other as before.
runtime: 0.2 s
also guarded by: supabase/tests/main_agent_setting_acts.sql (the row, written once, only for an active Administrator, with no instruction text)
also guarded by; supabase/tests/main_agent_removal_acts.sql (a removal's rows and its Activity log row)
also guarded by; scripts/check-install-main-agent.mjs (the same on the pinned Engine, in the install proof's agents area)
also guarded by; tests/activity-log.test.mjs (the row's words in both languages)
also guarded by; supabase/tests/agent_saves_log.sql and tests/components/activity-log.test.tsx (an Agent's own save: its row and its words)
also guarded by; supabase/tests/main_agent_routine_team_chat_acts.sql (the team chat row, once, an Administrator's only)
decision: new
decision; the Run path that drove the plugin tools left with the Conversation's Run (#1916)
decision, extended (#2908)
