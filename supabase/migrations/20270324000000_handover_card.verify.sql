-- The Lead's hand-off call and the old board's Cards this checked were dropped by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
-- A handover's Card follows it: one Card a Conversation may have, one log row a handover may write, and both written by
-- the Lead's call alone.
select json_build_object(
 'logged_on_the_card',position('''agent_handovers''' in pg_get_constraintdef((select oid from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check')))>0,
 'one_row_a_handover',exists(select 1 from pg_constraint where conrelid='public.company_log'::regclass and contype='u'
  and conkey=array(select attnum from pg_attribute where attrelid='public.company_log'::regclass and attname in ('source','source_id') order by attnum)),
 'rows_follow_their_agents',position('agents_hidden_from_me' in (select qual from pg_policies where schemaname='public' and tablename='company_log' and policyname='company_log_read'))>0
);
