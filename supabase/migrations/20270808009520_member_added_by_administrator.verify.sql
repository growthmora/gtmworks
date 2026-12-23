-- #952: the table takes a new Member from an Administrator alone, and a Screen note its words from a Member alone.
select json_build_object('administrator_adds',exists(select 1 from pg_policies where schemaname='public' and tablename='members'
 and policyname='member_insert' and cmd='INSERT' and with_check like '%is_company_owner(company_id)%'),
 'member_writes_back',position('is_member(note.company_id)' in pg_get_functiondef('public.send_back_screen_note(uuid,text)'::regprocedure))>0
  and position('is_member(note.company_id)' in pg_get_functiondef('public.answer_screen_note(uuid,text)'::regprocedure))>0);
