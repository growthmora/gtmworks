file: `question-runs.test.mjs`
promise: A question longer than its card keeps is shortened between characters, never inside one (#138, lib/run-parts.mjs askedOf, which a channel's Run uses).
runtime: —
also guarded by: engine-conversation.spec.ts (the same flow on the database)
also guarded by, supabase/tests/question_cards.sql (the claim, the closing and the log row)
decision: new
decision; the Conversation's old-record tests left with it (#883)
