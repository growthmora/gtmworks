-- #1481: a person's own voice overrides. Each person sets only their own; null is no override, so the Agent profile's
-- value holds; a value the approved design does not offer is refused; nobody signed out sets one.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
select is((select array[voice_longest_recording::text,voice_turn_end::text,voice_thinking_sound] from public.people where id='20000000-0000-0000-0000-000000000004'),array[null,null,null]::text[],'nobody has an override until they choose one');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select lives_ok($$select public.set_voice_preferences(30,1.5,'hum')$$,'a Viewer sets their own voice');
select is((select array[voice_longest_recording::text,voice_turn_end::text,voice_thinking_sound] from public.people where id=auth.uid()),array['30','1.5','hum'],'the three are saved on the person');
select throws_ok($$select public.set_voice_preferences(45,null,null)$$,'23514',null,'a recording length the design does not offer is refused');
select throws_ok($$select public.set_voice_preferences(null,3,null)$$,'23514',null,'a pause the design does not offer is refused');
select throws_ok($$select public.set_voice_preferences(null,null,'bell')$$,'23514',null,'a sound the design does not offer is refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
select lives_ok($$select public.set_voice_preferences(300,null,'none')$$,'another person sets theirs');
select lives_ok($$select public.set_voice_preferences(null,null,null)$$,'clearing every override is allowed');
reset role;
select is((select array[voice_longest_recording::text,voice_turn_end::text,voice_thinking_sound] from public.people where id='20000000-0000-0000-0000-000000000004'),array['30','1.5','hum'],'another person cannot change the first person''s voice');
select is((select voice_longest_recording from public.people where id='20000000-0000-0000-0000-000000000005'),null,'a cleared override is no override');
set local role anon;
select throws_ok($$select public.set_voice_preferences(60,null,null)$$,'42501',null,'anonymous cannot set a voice');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','',true);
select throws_ok($$select public.set_voice_preferences(60,null,null)$$,'P0001','authentication required','missing identity cannot set a voice');
select * from finish();
rollback;
