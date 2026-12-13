-- #3028 (was #2925): a first send refused before the Engine took it leaves no empty Conversation row. The server lets
-- the row that send wrote go when the send is refused after it (lib/conversation-start.mjs): the Engine keeps no session
-- for a message it never took, so the sidebar lists none. The send's check says whether it wrote the row in
-- 20270706030283_unsent_conversation_made_cutover.sql; until it does, nothing is let go.

-- The row a refused first send wrote, let go by the server (lib/conversation-start.mjs) for the person who sent it. Only a
-- row no later send touched goes: another send of the same Conversation moves last_message_at past created_at
-- (start_engine_conversation), and a row something else already points at stays (its foreign keys refuse the delete).
create function public.drop_unsent_conversation(conversation uuid, person uuid) returns boolean
 language plpgsql security definer set search_path to ''
as $$
begin
 if conversation is null or person is null then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('conversation_turn:'||conversation::text,0));
 delete from public.conversations v
  where v.id=conversation and v.person_id=person and v.last_message_at=v.created_at and not v.lead_opening
   and v.pinned_at is null and v.created_at>now()-interval '1 hour';
 return found;
exception when foreign_key_violation then return false;
end $$;

comment on function public.drop_unsent_conversation(uuid, uuid) is 'Lets go the row a first send wrote when the send was refused before the Engine took it (#3028, was #2925).';
revoke all on function public.drop_unsent_conversation(uuid, uuid) from public, anon, authenticated;
grant execute on function public.drop_unsent_conversation(uuid, uuid) to service_role;
