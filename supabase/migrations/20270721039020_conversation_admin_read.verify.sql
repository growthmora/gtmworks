-- #3902: every read policy of a Conversation and its child tables lets its owner or a Company Administrator read it,
-- and the page reads keep the reader's own Conversations list to the reader.
select json_build_object(
 'conversations_read',exists(select 1 from pg_policies where schemaname='public' and tablename='conversations' and policyname='conversations_read' and cmd='SELECT'
  and qual like '%person_id = auth.uid()%' and qual like '%is_company_owner(company_id)%' and qual like '%can_see_agent%'),
 'messages_read',exists(select 1 from pg_policies where schemaname='public' and tablename='conversation_messages' and policyname='conversation_messages_read' and cmd='SELECT'
  and qual like '%c.person_id = auth.uid()%' and qual like '%is_company_owner(c.company_id)%'),
 'notes_read',exists(select 1 from pg_policies where schemaname='public' and tablename='conversation_notes' and policyname='conversation_notes_read' and cmd='SELECT'
  and qual like '%is_company_owner(c.company_id)%'),
 'queued_turns_read',exists(select 1 from pg_policies where schemaname='public' and tablename='conversation_queued_turns' and policyname='conversation_queued_turns_read' and cmd='SELECT'
  and qual like '%is_company_owner(c.company_id)%'),
 'run_ends_read',exists(select 1 from pg_policies where schemaname='public' and tablename='conversation_run_ends' and policyname='conversation_run_ends_read' and cmd='SELECT'
  and qual like '%is_company_owner(c.company_id)%'),
 'run_ran_out_read',exists(select 1 from pg_policies where schemaname='public' and tablename='conversation_run_ran_out' and policyname='conversation_run_ran_out_read' and cmd='SELECT'
  and qual like '%is_company_owner(c.company_id)%'),
 'run_resets_read',exists(select 1 from pg_policies where schemaname='public' and tablename='conversation_run_resets' and policyname='conversation_run_resets_read' and cmd='SELECT'
  and qual like '%is_company_owner(c.company_id)%'),
 'attachments_read',exists(select 1 from pg_policies where schemaname='public' and tablename='conversation_attachments' and policyname='conversation_attachments_read' and cmd='SELECT'
  and qual like '%c.person_id = auth.uid()%' and qual like '%is_company_owner(c.company_id)%' and qual like '%can_see_agent%'),
 'file_read',exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='conversation_file_read' and cmd='SELECT'
  and qual like '%c.person_id = auth.uid()%' and qual like '%is_company_owner(c.company_id)%' and qual like '%can_see_agent%'),
 'page_reads_own_only',position('v.person_id=auth.uid()' in pg_get_functiondef('public.company_page_reads(text)'::regprocedure))>0
);
