-- #4454: a private Activity log row is an Administrator's to read, and a Manager's only when it says so or holds no
-- Conversation's words.
select json_build_object(
 'log_read',exists(select 1 from pg_policies where schemaname='public' and tablename='company_log' and policyname='company_log_read' and cmd='SELECT'
  and qual like '%= ''managers''%' and qual like '%hermes_agent_audit%' and qual like '%outside_assistant%'
  and (qual like '%THEN can_manage_company(company_id)%' and qual like '%ELSE is_company_owner(company_id)%'
    and qual like '%can_read_member_history(company_id)%' and qual like '%can_see_agent%'
   or qual like '%THEN (company_id = ANY (( SELECT my_companies(ARRAY[''owner''::text, ''manager''::text]) AS my_companies)::uuid[]))%' and qual like '%ELSE (company_id = ANY (( SELECT my_companies(ARRAY[''owner''::text]) AS my_companies)::uuid[]))%'
    and qual like '%company_id = ANY (( SELECT my_companies(ARRAY[''owner''::text, ''manager''::text, ''contributor''::text])%' and qual like '%agents_hidden_from_me%'))
);
