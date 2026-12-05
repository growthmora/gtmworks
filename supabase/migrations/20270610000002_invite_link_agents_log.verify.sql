-- #1432: both of an Invite link's lines name the Agents it gives, by id, and the helper that reads them is called by
-- those two functions alone.
select json_build_object(
 'made_names_agents',position('invite_link_agents(made)' in pg_get_functiondef('public.make_invite_link(uuid,text,text,uuid[],text)'::regprocedure))>0,
 'used_names_agents',position('invite_link_agents(link.id)' in pg_get_functiondef('public.claim_invite_link(text,uuid,text,text)'::regprocedure))>0,
 'helper_private',not has_function_privilege('authenticated','public.invite_link_agents(uuid)','execute')
  and not has_function_privilege('anon','public.invite_link_agents(uuid)','execute')
  and not has_function_privilege('service_role','public.invite_link_agents(uuid)','execute'),
 'grants_kept',has_function_privilege('authenticated','public.make_invite_link(uuid,text,text,uuid[],text)','execute')
  and has_function_privilege('service_role','public.claim_invite_link(text,uuid,text,text)','execute')
  and not has_function_privilege('authenticated','public.claim_invite_link(text,uuid,text,text)','execute')
);
