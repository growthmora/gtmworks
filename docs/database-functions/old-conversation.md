# The old Conversation record (108)

Generated from `supabase/schema.sql`, `supabase/register.json` and `tests/database-offenders.json` by `node scripts/database-functions.mjs write`; never edit it by hand. Back to [the index](../database-functions.md).

Guarded by `tests/old-conversation-off.test.mjs`.

**Tables (9):** `conversation_messages`, `conversation_attachments`, `conversation_queued_turns`, `conversation_notes`, `conversation_run_notes`, `conversation_run_reservations`, `conversation_run_resets`, `conversation_run_ran_out`, `conversation_run_ends`

**Functions (74):**

- `abandon_conversation_reservations`
- `agent_ask_to_open`
- `agent_propose_change`
- `agent_run_facts`
- `agent_save_rule`
- `agent_show_card`
- `answer_question`
- `begin_handover`
- `begin_start`
- `begin_turn_start`
- `claim_conversation_turn`
- `close_conversation_run`
- `close_conversation_run_out_of_usage`
- `close_conversation_run_ran_out`
- `close_ended_run_permissions`
- `close_ended_run_questions`
- `close_handover_follow_up`
- `close_handover_target`
- `command_handover`
- `conversation_busy`
- `conversation_handover_agents`
- `conversation_list`
- `conversation_message_hand_card`
- `conversation_open_run`
- `conversation_reply_card`
- `conversation_stamp`
- `conversation_title`
- `decide_permission`
- `discard_conversation_files`
- `end_handovers_stopped`
- `fail_conversation_turn`
- `keep_conversation_newest`
- `keep_unknown_start`
- `lead_agent_temperament`
- `lead_create_agent`
- `lead_hand_to_agent`
- `lead_request_agent`
- `link_conversation_files`
- `mark_hand_done`
- `open_conversation_runs`
- `pin_lead_brief`
- `pin_run`
- `pin_run_brief`
- `pin_run_history`
- `pin_run_model`
- `pin_run_tools`
- `pinned_run_note`
- `queue_conversation_turn`
- `queue_unknown_start`
- `queued_conversations`
- `queued_turn_start`
- `record_conversation_turn`
- `record_good_morning`
- `record_reply_end`
- `refuse_conversation_change`
- `refuse_conversation_run_model`
- `refuse_run_model`
- `release_conversation_run`
- `release_queued_start`
- `reply_card_waits`
- `reserve_conversation_files`
- `reserve_conversation_run`
- `reserve_conversation_turn`
- `resolve_waiting_on_reply`
- `restore_written_conversation`
- `retry_conversation_turn`
- `run_offers_tools`
- `send_conversation_message`
- `stop_conversation_work`
- `stop_open_handovers`
- `stopped_runs_open`
- `track_run_permission`
- `track_run_question`
- `written_message`

**Triggers (18):** `conversation_message_hand_card`, `conversation_messages_append_only`, `conversation_messages_link_files`, `conversation_messages_newest`, `conversation_messages_restore`, `conversation_notes_append_only`, `conversation_notes_restore`, `conversation_queued_turns_restore`, `conversation_queued_turns_visible_agent`, `conversation_reply_card`, `conversation_reply_end`, `conversation_run_ends_append_only`, `conversation_run_ends_closes_permissions`, `conversation_run_ends_closes_questions`, `conversation_run_ran_out_append_only`, `conversation_run_reservations_visible_agent`, `conversation_run_resets_append_only`, `resolve_waiting_on_reply`

**Policies (7):** `conversation_attachments.conversation_attachments_read`, `conversation_messages.conversation_messages_read`, `conversation_notes.conversation_notes_read`, `conversation_queued_turns.conversation_queued_turns_read`, `conversation_run_ends.conversation_run_ends_read`, `conversation_run_ran_out.conversation_run_ran_out_read`, `conversation_run_resets.conversation_run_resets_read`
