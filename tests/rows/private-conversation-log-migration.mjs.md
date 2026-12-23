file: `private-conversation-log-migration.mjs`
promise: Replays the private Conversation log migration (#4454, ADR 0072): the Activity log row of a deleted private Conversation, and every other private row with its words, is read by its person and the Company's Administrators and not by a Manager or another Contributor, rows written before the update included and none of them changed; a rule's rows, an Outside assistant's acts and the rows written for Managers stay readable by a Manager.
runtime: —
also guarded by: supabase/tests/question_cards.sql, hand_cards.sql, reply_cards.sql, review_cards.sql, permission_requests.sql (who reads each row, through its real writer)
decision: new (#4454)
