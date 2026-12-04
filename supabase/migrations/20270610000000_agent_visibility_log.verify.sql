-- #1354: a Members change log line names the Agent it is about, reads only where that Agent is shown, and reaches the
-- Activity log with it; set_agent_visible writes the line and keeps its grants.
select json_build_object(
 'agent_column',exists(select 1 from information_schema.columns where table_schema='public' and table_name='member_audit' and column_name='agent_id'),
 'read_follows_agent',(select position('can_see_agent' in pg_get_expr(polqual,polrelid))>0 from pg_policy where polname='audit_read' and polrelid='public.member_audit'::regclass),
 'actions',public.log_member_action('SHOW_AGENT')='agent_shown' and public.log_member_action('HIDE_AGENT')='agent_hidden'
  and public.log_member_action('GRANT_AGENT')='agent_granted',
 'log_carries_agent',position('new.agent_id' in pg_get_functiondef('public.log_member_change()'::regprocedure))>0,
 'switch_writes_line',position('SHOW_AGENT' in pg_get_functiondef('public.set_agent_visible(uuid,uuid,uuid,boolean)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.set_agent_visible(uuid,uuid,uuid,boolean)','execute')
  and not has_function_privilege('anon','public.set_agent_visible(uuid,uuid,uuid,boolean)','execute')
);
