-- #937 (spec #935; GLOSSARY: Fallback model): the Fallback model is applied to every Agent's profile in the Engine and
-- kept nowhere else. Nothing writes company_fallback_models any more, so a move to the Fallback model is told from the
-- chain the Run's own profile holds (lib/fallback-model.mjs logFallbackMove), and the database no longer refuses a move
-- whose provider the table does not name. A move still names a Company that exists, two models that differ, and only
-- the worker and the server log it, once per Run.
--
-- Nothing is dropped: the table, its rows, set_company_fallback_model and fallback_model_work stay, unread by this
-- release, for the removal spec (ADR 0036 item 6). The previous release calls record_fallback_move with the same
-- arguments, and a move it logs is still logged.
create or replace function public.record_fallback_move(c uuid, run text, from_provider text, from_model text, to_provider text, to_model text) returns boolean
language plpgsql security definer set search_path='' as $$
declare added integer;
begin
 if c is null or not exists(select 1 from public.companies co where co.id=c) then
  raise exception 'fallbackMoveInvalid' using errcode='22023';
 end if;
 insert into public.company_audit(company_id,actor_id,action,run_id,from_provider,from_model,to_provider,to_model)
  values (c,null,'fallback_model_used',run,from_provider,from_model,to_provider,to_model)
  on conflict (company_id,run_id) where run_id is not null do nothing;
 get diagnostics added=row_count;
 return added>0;
exception when check_violation or not_null_violation then
 raise exception 'fallbackMoveInvalid' using errcode='22023';
end $$;
revoke all on function public.record_fallback_move(uuid,text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.record_fallback_move(uuid,text,text,text,text,text) to service_role;
