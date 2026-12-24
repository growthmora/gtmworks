file: `agent-seers.test.mjs`
promise: Who sees a made Agent, as its card says it (#1548): an Agent just made is seen by the Administrators only, and a reader who may choose reads every Member who is not an Administrator, Managers first, each with whether they see it; one given it reads as Administrators and 1 Member, all of them as everyone; the main Agent is everyone's with nothing to choose; an Agent the reader does not see answers nothing and a refused read throws; a reader who may not choose is told only what agent_audience answers, counting no one and reading no other Member's row; a Company past the 1,000 rows PostgREST answers at once is read a page at a time, in order, so every Member is counted and the one without the Agent keeps it from reading as everyone.
promise: The access rows of a whole Company are paged in an order no two of them share.
runtime: 0.1 s
also guarded by: components/agent-seen.test.tsx (the drawing)
also guarded by, main-agent-makes-agent.spec.ts (the card on the local stack)
also guarded by, supabase/tests/member_agent_visibility.sql (who reads the rows)
decision: new (#1548)
