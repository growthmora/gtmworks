-- #1031: the Handover's table is kept, unread, and the main Agents' souls are checked again by the first start.
select json_build_object(
 'handover_table_kept',to_regclass('public.agent_handovers') is not null,
 'note_runs_kept',to_regclass('public.note_runs') is not null
);
