-- #3401: Cancel on an Invite link answers what happened (cancelled, used with the Member's name, or ended), touches only
-- a link still unused and not cancelled (one past its end is marked too, 20270711034011), and is still the
-- Administrator's alone. This file runs
-- against the final schema.
select json_build_object(
 'cancel_answers',(select prorettype='jsonb'::regtype from pg_proc where oid='public.cancel_invite_link(uuid,uuid)'::regprocedure),
 'answers_used_and_ended',position('''used''' in pg_get_functiondef('public.cancel_invite_link(uuid,uuid)'::regprocedure))>0
  and position('''ended''' in pg_get_functiondef('public.cancel_invite_link(uuid,uuid)'::regprocedure))>0,
 'live_links_only',position('used_at is null and cancelled_at is null' in pg_get_functiondef('public.cancel_invite_link(uuid,uuid)'::regprocedure))>0,
 'administrator_only',has_function_privilege('authenticated','public.cancel_invite_link(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.cancel_invite_link(uuid,uuid)','execute')
  and not has_function_privilege('service_role','public.cancel_invite_link(uuid,uuid)','execute')
  and position('is_company_owner' in pg_get_functiondef('public.cancel_invite_link(uuid,uuid)'::regprocedure))>0
);
