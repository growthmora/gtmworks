-- #876: the row holds its open Run; a signed-in person sends and ends one, and only the server holds one.
-- What this checked of a Conversation's Run was removed by 20270621015111_conversation_runs_removed_cutover.sql (#1511),
-- whose own check proves it gone.
select json_build_object(
 -- The Company switch this step added left in #883's cutover (20270430000001).
 'signed_in_only',has_function_privilege('authenticated','public.open_engine_conversation(uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.open_engine_conversation(uuid,uuid,uuid,text)','execute')
);
