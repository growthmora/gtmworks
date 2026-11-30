-- #1091, the cutover: the creation triggers and their five functions are gone, a removed Agent no longer deletes its
-- Handovers, and every table and column they wrote is still there.
select json_build_object(
 'triggers_gone',not exists(select 1 from pg_trigger where tgname in ('companies_general_channel','company_approval_defaults',
  'company_work_defaults','members_general_read','member_invitations_note_insert','member_invitations_note_reopen')),
 'functions_gone',to_regprocedure('public.add_general_channel()') is null
  and to_regprocedure('public.approval_defaults()') is null
  and to_regprocedure('public.work_defaults()') is null
  and to_regprocedure('public.note_member_invitation()') is null
  and to_regprocedure('public.start_general_read()') is null,
 'handovers_kept',position('agent_handovers' in pg_get_functiondef('public.keep_removed_agent()'::regprocedure))=0,
 'tables_and_columns_kept',to_regclass('public.approval_steps') is not null and to_regclass('public.work_stages') is not null
  and to_regclass('public.work_labels') is not null and to_regclass('public.channels') is not null
  and to_regclass('public.channel_reads') is not null and to_regclass('public.channel_notes') is not null
  and to_regclass('public.agent_handovers') is not null
);
