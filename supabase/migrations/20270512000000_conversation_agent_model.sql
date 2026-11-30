-- #1095 (spec #1089, vault decision 0096): a Conversation runs on its Agent's model, and has none of its own. The new
-- app sets a model only on the Agent's settings, the Engine's own profile, and starts every Run of a Conversation
-- without one, so the Engine uses the profile's own model.
--
-- This first step adds only a note: the previous release's send keeps the answer it was built for until the cutover
-- (20270512000001_conversation_agent_model_cutover.sql), as ADR 0023 requires. That release's lib/conversation-start.mjs
-- reads the answer's model and model_before to send its Run's model, and install.sh applies the cutover only once this
-- release's app answers and the previous release has stopped serving. The new app names no model and ignores both fields.
--
-- Nothing is dropped and no row is changed. conversations.model, model_before, good_morning and good_morning_day stay
-- until their removal spec (ADR 0036 item 6); the two Good morning columns have had no writer since #1075. The two
-- functions that set and refuse a Conversation's model stay with their meaning for the previous release, which still
-- calls them: this release calls neither, and the cutover removes only the send's two answer fields.
comment on function public.start_engine_conversation(uuid,uuid,uuid,text) is
 'A send of a Conversation: its session, Agent, note and opening. The model and model_before fields stay for the previous release until 20270512000001_conversation_agent_model_cutover.sql (#1095).';
