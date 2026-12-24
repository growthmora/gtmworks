begin;
create extension if not exists pgtap with schema extensions;
select plan(24);
-- #1260: a person who opens an Agent's Library deletes a file or an empty folder of its generated images or videos. The
-- database checks who may before the Engine is asked (check_library_change) and logs one row of the Company log with who,
-- the Agent, the Library folder and the path in it (log_library_change); never a file's content. #1263: in the work
-- folder a file is also uploaded and a folder made, each logged the same way, and only there.
-- RS Learning: 1 Owner, 2 Manager, 3 Contributor, 4 Viewer; Aleem (…0003) is another Company.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('e1000000-0000-0000-0000-000000001260','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000001260','Librarian',false,'ab-librarian'),
 ('e1000000-0000-0000-0000-000000001261','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000001261','Hidden',false,'ab-hidden'),
 ('e1000000-0000-0000-0000-000000001263','10000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000001263','Elsewhere',false,'ab-elsewhere');
-- Librarian is shown to the Manager, the Contributor and the Viewer (#15); Hidden to none of them; the Owner sees every Agent.
insert into public.member_agent_access(company_id,person_id,agent_id)
 select '10000000-0000-0000-0000-000000000001',('20000000-0000-0000-0000-00000000000'||n)::uuid,'e1000000-0000-0000-0000-000000001260' from generate_series(2,4) n;
create function pg_temp.library_rows() returns jsonb language sql security definer as $$
 select coalesce(jsonb_agg(jsonb_build_array(actor_id,subject,agent_id,action,details) order by id),'[]'::jsonb) from public.company_log
  where action like 'agent_library_%';
$$;
grant execute on function pg_temp.library_rows() to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.check_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260')$$,'the Owner may change an Agent''s Library');
select lives_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','deleted','images','promo.png')$$,'and logs a deletion');
select is(pg_temp.library_rows(),jsonb_build_array(jsonb_build_array('20000000-0000-0000-0000-000000000001','agent','e1000000-0000-0000-0000-000000001260','agent_library_deleted',
 jsonb_build_object('agent_name','Librarian','root','images','path','promo.png'))),'one row names who, the Agent, the folder and the path, and nothing of the file');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','deleted','videos','2026/clip.mp4')$$,'a Manager who sees the Agent may too');
select throws_ok($$select public.check_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001261')$$,'42501','agentLibraryNotAllowed','but not of an Agent hidden from them');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.check_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260')$$,'42501','agentLibraryNotAllowed','a Contributor is refused before the Engine is asked');
select throws_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','deleted','images','promo.png')$$,'42501','agentLibraryNotAllowed','and logs nothing');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.check_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260')$$,'42501','agentLibraryNotAllowed','so is a Viewer');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.check_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001263')$$,'42501','agentLibraryNotAllowed','an Agent of another Company is never changed from this one');
-- A path is the names the Library shows: never one that leaves it.
select throws_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','deleted','images','../memories/MEMORY.md')$$,'22023','agentLibraryInvalid','a path that climbs out is never logged');
select throws_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','deleted','images','/etc/hostname')$$,'22023','agentLibraryInvalid','nor an absolute one');
select throws_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','deleted','cache','x.png')$$,'22023','agentLibraryInvalid','nor a folder that is not the Library''s');
select throws_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','renamed','work','x.png')$$,'22023','agentLibraryInvalid','nor an act the Library does not do');
select throws_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','deleted','images','a\b.png')$$,'22023','agentLibraryInvalid','nor a name with a backslash');
select is(jsonb_array_length(pg_temp.library_rows()),2,'a refusal writes no row');
-- #1263: an upload, a new folder and a deletion in the work folder.
select lives_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','folder_made','work','brief')$$,'a new folder in the work folder is logged');
select lives_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','uploaded','work','brief/notes.pdf')$$,'so is an upload');
select lives_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','deleted','work','brief/notes.pdf')$$,'and a deletion there');
select is((select jsonb_agg(r->>3 order by n) from jsonb_array_elements(pg_temp.library_rows()) with ordinality as x(r,n) where r->4->>'root'='work'),
 '["agent_library_folder_made","agent_library_uploaded","agent_library_deleted"]'::jsonb,'one row each, under the act it is');
select throws_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','uploaded','images','x.png')$$,'22023','agentLibraryInvalid','an upload is only ever to the work folder');
select throws_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','folder_made','work','brief/../..')$$,'22023','agentLibraryInvalid','and a new folder never climbs out');
-- #4615: an Agent may have named a file with a colon.
select lives_ok($$select public.log_library_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001260','deleted','work','Q1: launch/Report 10:30.md')$$,'a deletion of a file an Agent named with a colon is logged');
reset role;
select ok(not has_function_privilege('anon','public.check_library_change(uuid,uuid)','execute') and not has_function_privilege('anon','public.log_library_change(uuid,uuid,text,text,text)','execute'),'no signed-out caller reaches the check or the log');
select ok(has_function_privilege('authenticated','public.check_library_change(uuid,uuid)','execute') and has_function_privilege('authenticated','public.log_library_change(uuid,uuid,text,text,text)','execute'),'a signed-in Member reaches both, which decide by Role');
select * from finish();
rollback;
