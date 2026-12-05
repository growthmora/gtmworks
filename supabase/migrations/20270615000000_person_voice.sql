-- #1481: a Member's own voice preferences (Omar, 2026-12-05, on #1481). Hermes keeps voice.max_recording_seconds,
-- voice.silence_duration and voice.thinking_sound per profile, and a profile is an Agent many people share; a person's
-- choice is their own override, kept here and never written to the shared profile. A null column is no override: the
-- Agent profile's own value holds. The longest recording governs the person's dictation; the turn's end and the thinking
-- sound are for their live voice conversations. The values are the approved design's choices (4-voice.html).
alter table public.people
 add column voice_longest_recording integer check (voice_longest_recording in (30,60,120,300)),
 add column voice_turn_end numeric(2,1) check (voice_turn_end in (0.5,1,1.5,2.5)),
 add column voice_thinking_sound text check (voice_thinking_sound in ('none','tick','hum'));
create function public.set_voice_preferences(longest_recording integer, turn_end numeric, thinking_sound text) returns void language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null then raise exception 'authentication required'; end if;
 update public.people set voice_longest_recording=longest_recording, voice_turn_end=turn_end, voice_thinking_sound=thinking_sound where id=auth.uid();
 if not found then raise exception 'person not found'; end if;
end $$;
revoke all on function public.set_voice_preferences(integer,numeric,text) from public, anon;
grant execute on function public.set_voice_preferences(integer,numeric,text) to authenticated;
