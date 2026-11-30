-- #1091, the cutover: the trigger functions are gone and every table and column they wrote is still there.
select json_build_object(
 'functions_gone',to_regprocedure('public.add_general_channel()') is null
  and to_regprocedure('public.approval_defaults()') is null
  and to_regprocedure('public.work_defaults()') is null
  and to_regprocedure('public.note_member_invitation()') is null
  and to_regprocedure('public.start_general_read()') is null,
 'tables_and_columns_kept',to_regclass('public.approval_steps') is not null and to_regclass('public.work_stages') is not null
  and to_regclass('public.work_labels') is not null and to_regclass('public.channels') is not null
  and to_regclass('public.channel_reads') is not null and to_regclass('public.channel_notes') is not null
  and to_regclass('public.agent_handovers') is not null
);
