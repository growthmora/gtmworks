-- #3903: the Conversation writer table is about people only (no message words), its rows follow #3902's read policy, and
-- every act function uses the owner-or-Administrator gate while the owner's own marks stay owner-only.
select json_build_object(
 'writer_table',exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='conversation_writers' and c.relkind='r'),
 'writer_rows_private',(select relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='conversation_writers'),
 'writer_read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='conversation_writers' and policyname='conversation_writers_read' and cmd='SELECT'
  and qual like '%c.person_id = auth.uid()%' and qual like '%is_company_owner(c.company_id)%'),
 'writer_no_words',not exists(select 1 from information_schema.columns where table_schema='public' and table_name='conversation_writers' and column_name in ('body','message','content','text')),
 'writer_service_writes',not has_function_privilege('authenticated','public.record_conversation_writer(uuid,uuid,uuid,uuid,bigint,text)','execute')
  and has_function_privilege('service_role','public.record_conversation_writer(uuid,uuid,uuid,uuid,bigint,text)','execute'),
 'act_gate',position('v.person_id=person' in pg_get_functiondef('public.conversation_can_act(uuid,uuid,uuid)'::regprocedure))>0
  and position('m.role=''owner''' in pg_get_functiondef('public.conversation_can_act(uuid,uuid,uuid)'::regprocedure))>0,
 'start_uses_gate',pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure) ~ 'conversation_(can_act\(c,conversation\)|may_send\(c,conversation,auth\.uid\(\)\))',
 'queue_uses_gate',position('conversation_can_act(c,conversation)' in pg_get_functiondef('public.queue_conversation_turn(uuid,uuid,uuid,uuid,text,boolean)'::regprocedure))>0,
 'branch_uses_gate',position('conversation_can_act(c,original,person)' in pg_get_functiondef('public.branch_conversation_row(uuid,uuid,uuid,uuid,text)'::regprocedure))>0,
 'permission_uses_gate',position('conversation_can_act(c,conversation)' in pg_get_functiondef('public.begin_permission_delivery(uuid,uuid)'::regprocedure))>0
  and position('conversation_can_act(c,conversation)' in pg_get_functiondef('public.record_permission_allowed(uuid,uuid,text[])'::regprocedure))>0,
 'archive_uses_gate',position('conversation_can_act(c,o.id)' in pg_get_functiondef('public.archive_conversations(uuid,uuid[])'::regprocedure))>0
  and position('conversation_can_act(c,o.id)' in pg_get_functiondef('public.restore_conversations(uuid,uuid[])'::regprocedure))>0
  and position('conversation_can_act(c,o.id)' in pg_get_functiondef('public.log_conversations_archived(uuid,uuid[],boolean)'::regprocedure))>0,
 'delete_uses_gate',position('conversation_can_act(c,chat,me)' in pg_get_functiondef('public.delete_conversation(uuid,uuid,text,text)'::regprocedure))>0
  and position('conversation_can_act(c,o.id)' in pg_get_functiondef('public.conversation_deletable(uuid,uuid)'::regprocedure))>0,
 'model_uses_gate',position('conversation_can_act(c,conversation)' in pg_get_functiondef('public.set_conversation_model(uuid,uuid,jsonb)'::regprocedure))>0
  and position('conversation_can_act(c,conversation)' in pg_get_functiondef('public.refuse_conversation_model(uuid,uuid,jsonb)'::regprocedure))>0,
 'own_marks_stay_own',position('v.person_id=(select auth.uid())' in pg_get_functiondef('public.own_conversations(uuid)'::regprocedure))>0
  and position('v.person_id=auth.uid()' in pg_get_functiondef('public.pin_conversations(uuid,uuid[],boolean)'::regprocedure))>0
  and position('v.person_id=auth.uid()' in pg_get_functiondef('public.read_conversations(uuid,uuid[],boolean,timestamp with time zone,timestamp with time zone[])'::regprocedure))>0
);
