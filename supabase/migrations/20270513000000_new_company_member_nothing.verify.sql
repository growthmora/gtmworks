-- #1091, the first step: the four functions the previous release calls keep their signatures and write no switched-off
-- Grant; on the final schema the cutover has also removed the triggers and the Handover delete. Nothing is dropped but
-- the five trigger functions.
select json_build_object(
 'agent_face_trigger_kept',exists(select 1 from pg_trigger where tgname='agent_removed_keeps_face' and not tgisinternal),
 'grants_not_written',position('grant_' in pg_get_functiondef('public.add_company_member(uuid,uuid,text,uuid[])'::regprocedure))=0
  and position('grant_' in pg_get_functiondef('public.complete_setup(uuid,text,text,text)'::regprocedure))=0
  and position('grant_' in pg_get_functiondef('public.create_company_with_owner(uuid,text,uuid,text,text,text)'::regprocedure))=0
  and position('grant_' in pg_get_functiondef('public.claim_invite_link(text,uuid,text,text)'::regprocedure))=0,
 'tables_and_columns_kept',to_regclass('public.approval_steps') is not null and to_regclass('public.work_stages') is not null
  and to_regclass('public.work_labels') is not null and to_regclass('public.channels') is not null
  and to_regclass('public.channel_reads') is not null and to_regclass('public.channel_notes') is not null
  and to_regclass('public.agent_handovers') is not null
  and (select count(*)=3 from pg_attribute where attrelid='public.members'::regclass
   and attname in ('grant_publishing','grant_money_figures','grant_customer_data') and not attisdropped)
);
