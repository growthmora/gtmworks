-- #4809: the Activity log's read policy asks each function once a read, and each answers a signed-in person for themself only.
select json_build_object(
 'read_once',exists(select 1 from pg_policies where schemaname='public' and tablename='company_log' and policyname='company_log_read' and cmd='SELECT'
  and qual like '%SELECT my_companies(%' and qual like '%SELECT agents_hidden_from_me(%'
  and qual !~ '(is_member|can_see_agent|is_company_owner|can_manage_company|can_read_member_history)\('),
 'a_signed_in_person_asks',has_function_privilege('authenticated','public.my_companies(text[])','execute') and has_function_privilege('authenticated','public.agents_hidden_from_me()','execute'),
 'nobody_signed_out_asks',not has_function_privilege('anon','public.my_companies(text[])','execute') and not has_function_privilege('anon','public.agents_hidden_from_me()','execute')
);
