-- #4908: a Kanban board is archived, no longer deleted, and its description, icon or default folder can be changed, so the
-- Activity log has a line for each. `board_deleted` stays: the lines written before this one keep saying what was done.
-- Two actions on public.company_audit and on the function that writes them; no table and no column.
alter table public.company_audit drop constraint company_audit_action_check;
alter table public.company_audit add constraint company_audit_action_check CHECK ((action = ANY (ARRAY['company_renamed'::text, 'agent_level_changed'::text, 'company_knowledge_changed'::text, 'app_connected'::text, 'app_disconnected'::text, 'app_keys_replaced'::text, 'subscription_connected'::text, 'subscription_disconnected'::text, 'provider_key_set'::text, 'provider_key_removed'::text, 'provider_switched'::text, 'fallback_model_used'::text, 'tool_key_entered'::text, 'tool_key_replaced'::text, 'tool_key_removed'::text, 'business_line_made'::text, 'business_line_edited'::text, 'business_line_removed'::text, 'skill_hub_installed'::text, 'skill_hub_updated'::text, 'skill_hub_removed'::text, 'live_voice_on'::text, 'live_voice_off'::text, 'board_made'::text, 'board_renamed'::text, 'board_deleted'::text, 'board_archived'::text, 'board_edited'::text, 'board_exported'::text, 'board_imported'::text])));

alter table public.company_audit drop constraint company_audit_values;
alter table public.company_audit add constraint company_audit_values CHECK ((((action = 'company_renamed'::text) AND (old_name IS NOT NULL) AND (new_name IS NOT NULL)) OR ((action = 'agent_level_changed'::text) AND (old_level >= 1) AND (old_level <= 3) AND (new_level >= 1) AND (new_level <= 3)) OR ((action = 'company_knowledge_changed'::text) AND (knowledge_part IS NOT NULL) AND (knowledge_cleared IS NOT NULL)) OR ((action = ANY (ARRAY['app_connected'::text, 'app_disconnected'::text, 'app_keys_replaced'::text])) AND (app IS NOT NULL)) OR ((action = ANY (ARRAY['subscription_connected'::text, 'subscription_disconnected'::text])) AND (provider = ANY (ARRAY['openai-codex'::text, 'anthropic'::text]))) OR ((action = ANY (ARRAY['provider_key_set'::text, 'provider_key_removed'::text])) AND (provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$'::text)) OR ((action = ANY (ARRAY['tool_key_entered'::text, 'tool_key_replaced'::text, 'tool_key_removed'::text])) AND (cardinality(env_names) = 1)) OR ((action = 'business_line_made'::text) AND (new_name IS NOT NULL) AND (line_slug IS NOT NULL)) OR ((action = 'business_line_edited'::text) AND (old_name IS NOT NULL) AND (new_name IS NOT NULL) AND (line_slug IS NOT NULL)) OR ((action = 'business_line_removed'::text) AND (old_name IS NOT NULL) AND (line_slug IS NOT NULL)) OR ((action = 'provider_switched'::text) AND (actor_id IS NULL) AND (switch_id IS NOT NULL) AND (from_account IS NOT NULL) AND (to_account IS NOT NULL) AND (from_name IS NOT NULL) AND (to_name IS NOT NULL) AND (provider = ANY (ARRAY['openai-codex'::text, 'anthropic'::text])) AND (switch_id ~ '^[0-9a-f]{32}$'::text) AND (from_account ~ '^[A-Za-z0-9_-]{1,64}$'::text) AND (to_account ~ '^[A-Za-z0-9_-]{1,64}$'::text) AND (from_account <> to_account) AND (from_name = btrim(from_name)) AND ((char_length(from_name) >= 1) AND (char_length(from_name) <= 80)) AND (from_name !~ '[[:cntrl:]]'::text) AND (to_name = btrim(to_name)) AND ((char_length(to_name) >= 1) AND (char_length(to_name) <= 80)) AND (to_name !~ '[[:cntrl:]]'::text)) OR ((action = 'fallback_model_used'::text) AND (actor_id IS NULL) AND (run_id IS NOT NULL) AND (from_provider IS NOT NULL) AND (from_model IS NOT NULL) AND (to_provider IS NOT NULL) AND (to_model IS NOT NULL) AND (run_id ~ '^[\w.:-]{1,200}$'::text) AND (from_provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$'::text) AND (to_provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$'::text) AND (from_model ~ '^[^\s[:cntrl:]]{1,200}$'::text) AND (to_model ~ '^[^\s[:cntrl:]]{1,200}$'::text) AND ((from_provider IS DISTINCT FROM to_provider) OR (from_model IS DISTINCT FROM to_model))) OR ((action = ANY (ARRAY['skill_hub_installed'::text, 'skill_hub_updated'::text, 'skill_hub_removed'::text])) AND (skill IS NOT NULL)) OR (action = ANY (ARRAY['live_voice_on'::text, 'live_voice_off'::text])) OR ((action = 'board_renamed'::text) AND (board_slug IS NOT NULL) AND (old_name IS NOT NULL) AND (new_name IS NOT NULL) AND (old_name <> new_name)) OR ((action = ANY (ARRAY['board_made'::text, 'board_deleted'::text, 'board_archived'::text, 'board_edited'::text, 'board_exported'::text, 'board_imported'::text])) AND (board_slug IS NOT NULL) AND (new_name IS NOT NULL))));

alter table public.company_audit drop constraint company_audit_board_slug;
alter table public.company_audit add constraint company_audit_board_slug CHECK (
CASE
    WHEN (action = ANY (ARRAY['board_made'::text, 'board_renamed'::text, 'board_deleted'::text, 'board_archived'::text, 'board_edited'::text, 'board_exported'::text, 'board_imported'::text])) THEN ((board_slug IS NOT NULL) AND (board_slug ~ '^[a-z0-9][a-z0-9_-]{0,63}$'::text))
    ELSE (board_slug IS NULL)
END);

create or replace function public.log_board_act(c uuid, act text, slug text, name text, old_name text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
 if not public.can_manage_company(c) then raise exception 'boardActNotAllowed' using errcode='42501'; end if;
 if act is null or act not in ('board_made','board_renamed','board_deleted','board_archived','board_edited','board_exported','board_imported')
  or slug is null or slug !~ '^[a-z0-9][a-z0-9_-]{0,63}$'
  or name is null or name <> btrim(name) or char_length(name) not between 1 and 80 or name ~ '[[:cntrl:]]'
  or act = 'board_renamed' and (old_name is null or old_name <> btrim(old_name) or char_length(old_name) not between 1 and 80
   or old_name ~ '[[:cntrl:]]' or old_name = name)
  or act <> 'board_renamed' and old_name is not null
  then raise exception 'boardActInvalid' using errcode='22023'; end if;
 insert into public.company_audit(company_id,actor_id,action,board_slug,new_name,old_name)
  values (c,auth.uid(),act,slug,log_board_act.name,log_board_act.old_name);
end $_$;
