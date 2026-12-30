file: `team-chat-mentions-routes.test.mjs`
promise: The route of a Team chat's "@" list gives the Members who may read the chat, two of one name told apart; the route of a person's own mentions reads them and marks one or all, and a request of another shape or site marks nothing (#5084). The chat read by a tab nobody looks at opens nothing.
runtime: 0.5 s
also guarded by: signed-out-answers.test.mjs (who may ask), supabase/tests/team_chat_mentions.sql (whose rows are answered)
decision: new (#5084)
