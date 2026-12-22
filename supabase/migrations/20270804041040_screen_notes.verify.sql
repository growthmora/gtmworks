-- #4104: Screen notes' table, drop list, private bucket and policies, state functions, and account deletion taking them.
select json_build_object(
 'tables',to_regclass('public.screen_notes') is not null and to_regclass('public.screen_note_picture_drops') is not null,
 'rls',(select relrowsecurity from pg_class where oid='public.screen_notes'::regclass),
 'read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='screen_notes' and policyname='screen_notes_read' and cmd='SELECT'
  and qual like '%is_member(company_id)%' and qual like '%is_company_owner(company_id)%'),
 'no_direct_writes',not has_table_privilege('authenticated','public.screen_notes','insert')
  and not has_table_privilege('authenticated','public.screen_notes','update')
  and not has_table_privilege('authenticated','public.screen_notes','delete')
  and has_table_privilege('authenticated','public.screen_notes','select'),
 'bucket',exists(select 1 from storage.buckets where id='screen-notes' and not public and file_size_limit=2097152),
 'picture_policies',(select count(*)=3 from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('screen_note_picture_read','screen_note_picture_write','screen_note_picture_remove')),
 'functions',to_regprocedure('public.save_screen_note(uuid,uuid,text,text,text,text,text,jsonb,text,jsonb,text,jsonb,text,boolean,text)') is not null
  and to_regprocedure('public.edit_screen_note(uuid,text,text)') is not null
  and to_regprocedure('public.delete_screen_note(uuid)') is not null
  and to_regprocedure('public.send_screen_notes(uuid,uuid)') is not null
  and to_regprocedure('public.screen_notes_send_idle(uuid)') is not null
  and to_regprocedure('public.decide_screen_note(uuid,boolean,text)') is not null
  and to_regprocedure('public.answer_screen_note(uuid,text)') is not null
  and to_regprocedure('public.send_back_screen_note(uuid,text)') is not null
  and to_regprocedure('public.set_screen_note_state(uuid,text,text,text,text)') is not null,
 'delete_takes_notes',position('delete from public.screen_notes' in pg_get_functiondef('public.delete_my_account()'::regprocedure))>0,
 'drop_trigger',exists(select 1 from pg_trigger where tgname='screen_note_picture_drop')
);
