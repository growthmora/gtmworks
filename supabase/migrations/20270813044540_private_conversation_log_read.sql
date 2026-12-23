-- #4454 (ADR 0072): an Activity log row that carries the title or the words of a private Conversation is read by the
-- person it is kept for (its actor, or its teller) and the Company's Administrators; a Manager is not one. `private` true
-- was read by Managers too. It now means Administrators, whatever a later source writes, but for two sources Managers
-- still read, whose `private` true rows are:
--   hermes_agent_audit  what became of a rule an Agent was told: Managers read the rule itself (agent_rules_read);
--   outside_assistant   an act through an Outside assistant: names its Agent and assistant, never a word (#2136).
-- An archive or a restore (conversation_archives) names only its Agent today, but #674's first releases wrote the
-- Conversation's title there, so it is closed too. The rule is the policy's alone, so rows already written follow it and
-- none is rewritten. Every other clause is as #3995 left it.
alter policy company_log_read on public.company_log using (
 public.is_member(company_id) and public.can_see_agent(company_id, agent_id) and public.can_see_agent(company_id, actor_id)
 and (card_agent_id is null or public.can_see_agent(company_id, card_agent_id) or actor_id=auth.uid() or details->>'teller'=auth.uid()::text)
 and (card_conversation_agent_id is null or public.can_see_agent(company_id, card_conversation_agent_id) or actor_id=auth.uid() or details->>'teller'=auth.uid()::text)
 and (details->>'channel_id' is null or actor_id=auth.uid() or details->>'teller'=auth.uid()::text or public.is_company_owner(company_id))
 and (details->>'private' is null or actor_id=auth.uid() or details->>'teller'=auth.uid()::text
  or case when details->>'private'='managers' or (details->>'private'='true' and source in ('hermes_agent_audit','outside_assistant'))
   then public.can_manage_company(company_id) else public.is_company_owner(company_id) end)
 and (source <> 'member_audit' or public.can_read_member_history(company_id)));
