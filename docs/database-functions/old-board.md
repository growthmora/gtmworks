# The old board (161)

Generated from `supabase/schema.sql`, `supabase/register.json` and `tests/database-offenders.json` by `node scripts/database-functions.mjs write`; never edit it by hand. Back to [the index](../database-functions.md).

Guarded by `tests/old-board-off.test.mjs`.

**Tables (14):** `work_cards`, `work_stages`, `work_labels`, `work_card_labels`, `work_checklist`, `work_activity`, `work_creatives`, `work_versions`, `work_comments`, `work_attachments`, `work_assignees`, `work_card_moves`, `work_card_visits`, `approval_steps`

**Functions (73):**

- `add_waiting_item`
- `agent_run_facts`
- `agent_states`
- `answer_note_start`
- `approval_actor`
- `approval_card_guard`
- `approval_holds`
- `archive_cards`
- `archived_card_count`
- `archived_card_list`
- `archived_cards`
- `attach_files`
- `backfill_review_approvals`
- `begin_note_start`
- `board_cards`
- `can_see_card`
- `can_see_card_file`
- `card_archive_stops`
- `card_chat_person`
- `card_wait`
- `change_work_card`
- `channel_board_card`
- `channel_hand_to_agent`
- `channel_reply_card`
- `channel_run_card`
- `close_handover_answer`
- `close_handover_target`
- `close_note_run`
- `conversation_reply_card`
- `conversation_stamp`
- `create_card_request`
- `create_work_card`
- `crew`
- `decide_approval`
- `edit_card_note`
- `edit_work_card`
- `good_morning_waits`
- `guard_card_channel`
- `guard_card_conversation`
- `guard_note_edit`
- `guard_work_assignee`
- `guard_work_stage_kind`
- `handover_hand_to_agent`
- `lead_hand_to_agent`
- `log_card_activity`
- `log_card_comment`
- `move_work_card`
- `move_work_card_to_column`
- `note_mentions`
- `place_work_card`
- `refuse_note_delete`
- `remove_approval_step`
- `reply_card_waits`
- `required_work_stage`
- `resolve_waiting_on_card`
- `restore_cards`
- `save_approval_step`
- `schedule_approved_card`
- `stamp_card_visit`
- `stamp_note_time`
- `start_card_conversation`
- `stop_card_work`
- `stop_named_channel_run`
- `undo_work_card_move`
- `work_audit`
- `work_card_latest_move`
- `work_card_moved`
- `work_card_place`
- `work_comment_author`
- `work_guard`
- `work_stage_column`
- `work_stage_key_guard`
- `work_stage_place`

**Triggers (28):** `approval_card_guard`, `resolve_waiting_on_card`, `schedule_approved_card`, `stamp_card_visit`, `work_activity_company_log`, `work_assignee_active`, `work_audit`, `work_audit`, `work_audit`, `work_audit`, `work_audit`, `work_audit`, `work_audit`, `work_card_channel_guard`, `work_card_conversation_guard`, `work_card_guard`, `work_card_moved`, `work_card_place`, `work_cards_keep_agent`, `work_comment_author_guard`, `work_comments_company_log`, `work_comments_mentions`, `work_comments_never_deleted`, `work_comments_note_edit`, `work_comments_note_time`, `work_stage_key_guard`, `work_stage_kind_guard`, `work_stage_place`

**Policies (46):** `approval_steps.approval_steps_read`, `work_activity.card_agent_visible`, `work_activity.card_agent_visible_write`, `work_activity.work_read`, `work_assignees.card_agent_visible`, `work_assignees.card_agent_visible_write`, `work_assignees.work_read`, `work_assignees.work_write`, `work_attachments.attachments_insert`, `work_attachments.attachments_read`, `work_attachments.card_agent_visible`, `work_attachments.card_agent_visible_write`, `work_card_labels.card_agent_visible`, `work_card_labels.card_agent_visible_write`, `work_card_labels.work_read`, `work_card_labels.work_write`, `work_card_moves.work_card_moves_read`, `work_card_visits.card_agent_visible`, `work_card_visits.card_agent_visible_write`, `work_card_visits.card_visits_insert`, `work_card_visits.card_visits_read`, `work_card_visits.card_visits_update`, `work_cards.card_agent_visible`, `work_cards.card_current`, `work_cards.work_read`, `work_cards.work_write`, `work_checklist.card_agent_visible`, `work_checklist.card_agent_visible_write`, `work_checklist.work_read`, `work_checklist.work_write`, `work_comments.card_agent_visible`, `work_comments.card_agent_visible_write`, `work_comments.work_comment_insert`, `work_comments.work_read`, `work_creatives.card_agent_visible`, `work_creatives.card_agent_visible_write`, `work_creatives.work_read`, `work_creatives.work_write`, `work_labels.work_manage`, `work_labels.work_read`, `work_stages.work_manage`, `work_stages.work_read`, `work_versions.card_agent_visible`, `work_versions.card_agent_visible_write`, `work_versions.work_read`, `work_versions.work_write`
