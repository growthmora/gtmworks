-- #1125: an Always allow from a Conversation takes the Agent's revoke hold, which only a signed-in person reaches.
select json_build_object(
 'delivery_takes_the_revoke_hold',position('agent_permission_revokes' in pg_get_functiondef('public.begin_permission_delivery(uuid,uuid)'::regprocedure))>0
  and position('agent_permission_revokes' in pg_get_functiondef('public.end_permission_delivery(uuid,uuid,timestamptz)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.begin_permission_delivery(uuid,uuid)','execute')
  and has_function_privilege('authenticated','public.end_permission_delivery(uuid,uuid,timestamptz)','execute')
  and not has_function_privilege('anon','public.begin_permission_delivery(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.end_permission_delivery(uuid,uuid,timestamptz)','execute'),
 'nothing_dropped',to_regprocedure('public.agent_permission_sending(uuid,uuid)') is not null
  and to_regprocedure('public.permission_revoke_held(uuid)') is not null
);
