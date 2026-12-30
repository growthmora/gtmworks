file: `plugin-questions.test.mjs`
promise: An Agent leaves a question for the person whose message its Turn answers through its own tool, whole and once, and writes it anew, withdraws it or closes it as answered; a question that would go ahead without an answer, or that a card cannot hold, is refused in words it can act on; a Routine, a webhook, a board Task and a sub-agent leave none and are told what to do instead; and as a Turn begins the Agent is told what waits on its person and what closed unanswered (#5559, ADR 0102).
runtime: 2 s
also guarded by: supabase/tests/agent_questions.sql (whose each question is, and its rules in the database)
also guarded by, agent-questions.spec.ts (from the tool to the Turn an answer starts)
decision: new (#5559)
