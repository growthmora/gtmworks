-- #1093 (spec #1089): the waiting list and the read rules of the tables that stay name no switched-off table. The list
-- reads the reader's waiting items and the Agents waiting for their keys; the old board, the requests, the old
-- Conversation record's cards, Channels and the rule record leave it. The waiting items' and the Company log's rules keep
-- what exists: the item's person, Company and Conversation's Agent, and the log's Member, Agent and private rows. The old
-- board's Card rules and the Channel log rule are gone, and nothing is dropped but those three policies.
select json_build_object(
 'list_from_what_exists',position('work_cards' in pg_get_functiondef('public.waiting_list(uuid)'::regprocedure))=0
  and position('work_stages' in pg_get_functiondef('public.waiting_list(uuid)'::regprocedure))=0
  and position('approval_steps' in pg_get_functiondef('public.waiting_list(uuid)'::regprocedure))=0
  and position('lead_agent_requests' in pg_get_functiondef('public.waiting_list(uuid)'::regprocedure))=0
  and position('reply_cards' in pg_get_functiondef('public.waiting_list(uuid)'::regprocedure))=0
  and position('channels' in pg_get_functiondef('public.waiting_list(uuid)'::regprocedure))=0
  and position('agent_change_proposals' in pg_get_functiondef('public.waiting_list(uuid)'::regprocedure))=0
  and position('agent_access_requests' in pg_get_functiondef('public.waiting_list(uuid)'::regprocedure))=0,
 'list_keeps_what_waits',position('waiting_items' in pg_get_functiondef('public.waiting_list(uuid)'::regprocedure))>0
  and position('''agent_key''' in pg_get_functiondef('public.waiting_list(uuid)'::regprocedure))>0
  and pg_get_function_result('public.waiting_list(uuid)'::regprocedure)='TABLE(kind text, id bigint, title text, body text, asked_by text, card_id bigint, conversation_id uuid, created_at timestamp with time zone)'
  and not (select prosecdef from pg_proc where oid='public.waiting_list(uuid)'::regprocedure),
 'items_rule_reads_what_exists',position('can_see_conversation_agent' in (select qual from pg_policies where schemaname='public'
   and tablename='waiting_items' and policyname='waiting_items_read'))>0
  and position('can_decide_waiting_rule' in (select qual from pg_policies where schemaname='public'
   and tablename='waiting_items' and policyname='waiting_items_read'))=0
  and position('channel_messages' in (select qual from pg_policies where schemaname='public'
   and tablename='waiting_items' and policyname='waiting_items_read'))=0,
 'old_card_rules_gone',not exists(select 1 from pg_policies where schemaname='public' and policyname='card_agent_visible'
   and tablename in ('waiting_items','company_log'))
  and not exists(select 1 from pg_policies where schemaname='public' and policyname='card_agent_visible_write'
   and tablename in ('waiting_items','company_log')),
 'channel_log_rule_gone',not exists(select 1 from pg_policies where schemaname='public' and tablename='company_log' and policyname='channel_archive_rows'),
 'log_rule_reads_what_exists',position('can_see_agent' in (select qual from pg_policies where schemaname='public'
   and tablename='company_log' and policyname='company_log_read'))>0
  and position('private' in (select qual from pg_policies where schemaname='public'
   and tablename='company_log' and policyname='company_log_read'))>0
  and position('card_agent_id' in (select qual from pg_policies where schemaname='public'
   and tablename='company_log' and policyname='company_log_read'))>0
  and position('channel_id' in (select qual from pg_policies where schemaname='public'
   and tablename='company_log' and policyname='company_log_read'))>0
  and position('public.work_cards' in (select qual from pg_policies where schemaname='public'
   and tablename='company_log' and policyname='company_log_read'))=0
  and position('public.channels' in (select qual from pg_policies where schemaname='public'
   and tablename='company_log' and policyname='company_log_read'))=0,
 'card_rows_name_their_agent',exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_log'
   and column_name='card_agent_id')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_log'
   and column_name='card_conversation_agent_id')
  and (select bool_and(position('card_agent_id' in pg_get_functiondef(f))>0 and position('card_conversation_agent_id' in pg_get_functiondef(f))>0)
   from unnest(array['public.log_card_activity()','public.log_card_comment()','public.lead_hand_to_agent(uuid,text,text,text,text,text)',
    'public.handover_hand_to_agent(bigint,text,text,text,text,text)','public.conversation_reply_card()','public.close_note_run(bigint,text,text,text,bigint,bigint)',
    'public.channel_run_card()','public.channel_reply_card()','public.channel_hand_to_agent(bigint,text,text,text,text,text)',
    'public.close_handover_answer(bigint,text,text,text)','public.close_handover_target(bigint,text,text,text)']::regprocedure[]) f),
 'channel_rows_name_their_channel',position('channel_id' in pg_get_functiondef('public.channel_reply_card()'::regprocedure))>0
  and position('channel_id' in pg_get_functiondef('public.channel_hand_to_agent(bigint,text,text,text,text,text)'::regprocedure))>0
  and position('channel_id' in pg_get_functiondef('public.handover_hand_to_agent(bigint,text,text,text,text,text)'::regprocedure))>0
  and position('channel_id' in pg_get_functiondef('public.mark_channel_hand_done(uuid,uuid,bigint)'::regprocedure))>0,
 'waiting_items_follow_their_card',exists(select 1 from information_schema.columns where table_schema='public' and table_name='waiting_items' and column_name='card_agent_id')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='waiting_items' and column_name='card_conversation_agent_id')
  and position('card_agent_id' in (select qual from pg_policies where schemaname='public' and tablename='waiting_items' and policyname='waiting_items_read'))>0
  and position('card_conversation_agent_id' in (select qual from pg_policies where schemaname='public' and tablename='waiting_items' and policyname='waiting_items_read'))>0,
 'chat_log_from_what_exists',position('work_cards' in pg_get_functiondef('public.log_chat_event(uuid,uuid,text,text,text,jsonb,uuid,text,bigint,timestamptz)'::regprocedure))=0
  and position('''agent''' in pg_get_functiondef('public.log_chat_event(uuid,uuid,text,text,text,jsonb,uuid,text,bigint,timestamptz)'::regprocedure))>0,
 'log_permanent_without_the_note',position('public.work_comments' in pg_get_functiondef('public.refuse_log_change()'::regprocedure))=0
  and position('raise exception ''logIsPermanent''' in pg_get_functiondef('public.refuse_log_change()'::regprocedure))>0,
 'nothing_dropped',to_regclass('public.waiting_items') is not null and to_regclass('public.company_log') is not null
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='waiting_items' and column_name='card_id')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='waiting_items' and column_name='agent_rule_id')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='waiting_items' and column_name='channel_message_id')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='waiting_items' and column_name='note_id')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_log' and column_name='card_agent_id')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_log' and column_name='card_conversation_agent_id')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='waiting_items' and column_name='card_agent_id')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='waiting_items' and column_name='card_conversation_agent_id')
  and exists(select 1 from pg_trigger where tgrelid='public.company_log'::regclass and tgname='company_log_append_only' and tgenabled='O')
  and has_function_privilege('authenticated','public.waiting_list(uuid)','execute')
  and not has_function_privilege('anon','public.waiting_list(uuid)','execute')
);
