begin;
create extension if not exists pgtap with schema extensions;
select plan(30);
-- #3908: a person's own coloured labels on their Conversations are theirs alone, per Company; an Administrator's
-- labels on another person's Conversation are the Administrator's; a deleted label and a deleted Conversation each take
-- their marks with them; the sidebar view accepts Group by label and a labels filter.

do $$ begin
 if not exists(select 1 from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default) then
  insert into public.hermes_agents(id,company_id,name,is_default,profile)
   values('a3908000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','Lead',true,'co-1000000000000000000000000000000001');
 end if;
end $$;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id)
 select 'c3908000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',id,'Lead','s-label-owner'
  from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default order by id limit 1;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id)
 select 'c3908000-0000-4000-8000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003',id,'Lead','s-label-contributor'
  from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default order by id limit 1;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id)
 select 'c3908000-0000-4000-8000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',id,'Lead','s-label-temp'
  from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default order by id limit 1;

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.conversation_labels_read('10000000-0000-0000-0000-000000000001')->'labels','[]'::jsonb,'a person starts with no labels');
select is(public.make_conversation_label('10000000-0000-0000-0000-000000000001',' Client ','jade')->>'name','Client','a label is made with a trimmed name and a face colour');
select set_config('label.owner',public.conversation_labels_read('10000000-0000-0000-0000-000000000001')->'labels'->0->>'id',true);
reset role;
select is((select color from public.conversation_labels where id=current_setting('label.owner')::uuid),'jade','the colour is kept');
select is((select person_id from public.conversation_labels where id=current_setting('label.owner')::uuid),'20000000-0000-0000-0000-000000000001'::uuid,'the label belongs to its maker');
set local role authenticated;
select throws_ok($$select public.make_conversation_label('10000000-0000-0000-0000-000000000001','Bad','orange')$$,'22023','conversationLabelInvalid','a colour outside the eight is refused');
select throws_ok($$select public.make_conversation_label('10000000-0000-0000-0000-000000000001','   ','sky')$$,'22023','conversationLabelInvalid','an empty name is refused');

-- Another person reads and writes their own labels alone.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is(jsonb_array_length(public.conversation_labels_read('10000000-0000-0000-0000-000000000001')->'labels'),0,'another person reads none of the first person''s labels');
select is(public.make_conversation_label('10000000-0000-0000-0000-000000000001','Personal','rose')->>'color','rose','another person makes their own label');
select set_config('label.personal',public.conversation_labels_read('10000000-0000-0000-0000-000000000001')->'labels'->0->>'id',true);
select is(public.rename_conversation_label('10000000-0000-0000-0000-000000000001',current_setting('label.owner')::uuid,'Stolen'),null::jsonb,'a person cannot rename another person''s label');
select is(public.delete_conversation_label('10000000-0000-0000-0000-000000000001',current_setting('label.owner')::uuid),false,'nor delete it');
select is(public.set_conversation_label('10000000-0000-0000-0000-000000000001',current_setting('label.owner')::uuid,'c3908000-0000-4000-8000-000000000002'::uuid,true),false,'nor put it on their own Conversation');
reset role;
select is((select name from public.conversation_labels where id=current_setting('label.owner')::uuid),'Client','the other person''s label is unchanged');
set local role authenticated;
select is(public.set_conversation_label('10000000-0000-0000-0000-000000000001',current_setting('label.personal')::uuid,'c3908000-0000-4000-8000-000000000002'::uuid,true),true,'a person puts their own label on their own Conversation');
reset role;
select is((select count(*)::int from public.conversation_label_marks where label_id=current_setting('label.personal')::uuid and conversation_id='c3908000-0000-4000-8000-000000000002'),1,'the mark is kept');
set local role authenticated;

-- An Administrator's labels on another person's Conversation are the Administrator's.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.set_conversation_label('10000000-0000-0000-0000-000000000001',current_setting('label.owner')::uuid,'c3908000-0000-4000-8000-000000000002'::uuid,true),true,'an Administrator puts their own label on another person''s Conversation');
select is(public.set_conversation_label('10000000-0000-0000-0000-000000000001',current_setting('label.owner')::uuid,'c3908000-0000-4000-8000-000000000001'::uuid,true),true,'and on their own');
select is(jsonb_array_length(public.conversation_labels_read('10000000-0000-0000-0000-000000000001')#>ARRAY['marks','c3908000-0000-4000-8000-000000000002']),1,'the Administrator reads their own mark on the other person''s Conversation');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is(jsonb_array_length(public.conversation_labels_read('10000000-0000-0000-0000-000000000001')#>ARRAY['marks','c3908000-0000-4000-8000-000000000002']),1,'the Conversation''s owner sees only their own label on it');
select is((public.conversation_labels_read('10000000-0000-0000-0000-000000000001')#>ARRAY['marks','c3908000-0000-4000-8000-000000000002'])->>0,current_setting('label.personal'),'and it is their own label');

-- Renaming and deleting a label touch its maker's alone, and its marks go with it.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.rename_conversation_label('10000000-0000-0000-0000-000000000001',current_setting('label.owner')::uuid,'Clients')->>'name','Clients','its maker renames the label');
select is(public.delete_conversation_label('10000000-0000-0000-0000-000000000001',current_setting('label.personal')::uuid),false,'another person cannot delete the Contributor''s label');
select is(public.delete_conversation_label('10000000-0000-0000-0000-000000000001',current_setting('label.owner')::uuid),true,'its maker deletes it');
reset role;
select is((select count(*)::int from public.conversation_label_marks where label_id=current_setting('label.owner')::uuid),0,'deleting a label takes its marks with it');
set local role authenticated;

-- A deleted Conversation takes its labels with it.
select is(public.make_conversation_label('10000000-0000-0000-0000-000000000001','Temp','sky')->>'name','Temp','a label for a Conversation to delete');
select set_config('label.temp',public.conversation_labels_read('10000000-0000-0000-0000-000000000001')->'labels'->0->>'id',true);
select is(public.set_conversation_label('10000000-0000-0000-0000-000000000001',current_setting('label.temp')::uuid,'c3908000-0000-4000-8000-000000000003'::uuid,true),true,'the label is put on that Conversation');
reset role;
delete from public.conversations where id='c3908000-0000-4000-8000-000000000003';
select is((select count(*)::int from public.conversation_label_marks where label_id=current_setting('label.temp')::uuid),0,'a deleted Conversation''s labels go with it');

-- Someone outside the Company reads and writes none, and the sidebar view keeps the new choices.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000099',true);
select is(public.conversation_labels_read('10000000-0000-0000-0000-000000000001'),null::jsonb,'someone outside the Company reads no labels');
select throws_ok($$select public.make_conversation_label('10000000-0000-0000-0000-000000000001','Borrowed','sky')$$,'42501','conversationLabelNotAllowed','nor makes one there');
reset role;
select is(public.sidebar_view_fits('{"conversations":{"group":"label","labels":["l1"]}}'::jsonb),true,'the sidebar view keeps Group by label and a labels filter');
select is(public.sidebar_view_fits('{"conversations":{"labels":[1]}}'::jsonb),false,'labels are strings only');
select * from finish();
rollback;
