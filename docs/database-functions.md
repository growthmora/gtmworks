# What each switched-off group takes with it

Generated from `supabase/schema.sql`, `supabase/register.json` and `tests/database-offenders.json` by `node scripts/database-functions.mjs write`; never edit it by hand. `tests/database-functions.test.mjs` fails when a function is neither staying nor leaving, when something that stays names a switched-off table or column, when product code calls a function that leaves, or when a known offender no longer offends (#1090, spec #1089).

A database function **stays** when product code calls it, or a trigger or policy of a table that stays runs it, and so does every function those call in turn. Every other function **leaves** with the group, or groups, of the switched-off tables it names, or whose trigger or policy on a switched-off table runs it. A trigger or policy of a table that stays stays; one of a switched-off table leaves. The list of known offenders is a function, trigger or policy that stays and still names a switched-off table or column: each is cleared by the ticket of spec #1089 named with it, and the list can only shrink. A function and its overloads are one name, a table is switched off when the register puts it in the group `off`, and a function that names tables of more than one group appears under each.

## Counts

| | All | Stay | Leave |
|---|---|---|---|
| Functions | 539 | 186 | 353 |
| Triggers | 81 | 24 | 57 |
| Policies | 116 | 31 | 85 |
| Switched-off columns | 20 | | |
| Known offenders | 57 | | |

## The old board (160)

Guarded by `tests/old-board-off.test.mjs`.

**Tables (14):** `work_cards`, `work_stages`, `work_labels`, `work_card_labels`, `work_checklist`, `work_activity`, `work_creatives`, `work_versions`, `work_comments`, `work_attachments`, `work_assignees`, `work_card_moves`, `work_card_visits`, `approval_steps`

**Functions (71):**

- `add_waiting_item`
- `agent_run_facts`
- `agent_states`
- `answer_note_start`
- `approval_actor`
- `approval_card_guard`
- `archive_cards`
- `archived_card_count`
- `archived_card_list`
- `archived_cards`
- `attach_files`
- `backfill_review_approvals`
- `begin_note_start`
- `board_cards`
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
- `log_note_edit`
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

**Triggers (29):** `approval_card_guard`, `resolve_waiting_on_card`, `schedule_approved_card`, `stamp_card_visit`, `work_activity_company_log`, `work_assignee_active`, `work_audit`, `work_audit`, `work_audit`, `work_audit`, `work_audit`, `work_audit`, `work_audit`, `work_card_channel_guard`, `work_card_conversation_guard`, `work_card_guard`, `work_card_moved`, `work_card_place`, `work_cards_keep_agent`, `work_comment_author_guard`, `work_comments_company_log`, `work_comments_log_edit`, `work_comments_mentions`, `work_comments_never_deleted`, `work_comments_note_edit`, `work_comments_note_time`, `work_stage_key_guard`, `work_stage_kind_guard`, `work_stage_place`

**Policies (46):** `approval_steps.approval_steps_read`, `work_activity.card_agent_visible`, `work_activity.card_agent_visible_write`, `work_activity.work_read`, `work_assignees.card_agent_visible`, `work_assignees.card_agent_visible_write`, `work_assignees.work_read`, `work_assignees.work_write`, `work_attachments.attachments_insert`, `work_attachments.attachments_read`, `work_attachments.card_agent_visible`, `work_attachments.card_agent_visible_write`, `work_card_labels.card_agent_visible`, `work_card_labels.card_agent_visible_write`, `work_card_labels.work_read`, `work_card_labels.work_write`, `work_card_moves.work_card_moves_read`, `work_card_visits.card_agent_visible`, `work_card_visits.card_agent_visible_write`, `work_card_visits.card_visits_insert`, `work_card_visits.card_visits_read`, `work_card_visits.card_visits_update`, `work_cards.card_agent_visible`, `work_cards.card_current`, `work_cards.work_read`, `work_cards.work_write`, `work_checklist.card_agent_visible`, `work_checklist.card_agent_visible_write`, `work_checklist.work_read`, `work_checklist.work_write`, `work_comments.card_agent_visible`, `work_comments.card_agent_visible_write`, `work_comments.work_comment_insert`, `work_comments.work_read`, `work_creatives.card_agent_visible`, `work_creatives.card_agent_visible_write`, `work_creatives.work_read`, `work_creatives.work_write`, `work_labels.work_manage`, `work_labels.work_read`, `work_stages.work_manage`, `work_stages.work_read`, `work_versions.card_agent_visible`, `work_versions.card_agent_visible_write`, `work_versions.work_read`, `work_versions.work_write`

## The old Conversation record (106)

Guarded by `tests/old-conversation-off.test.mjs`.

**Tables (9):** `conversation_messages`, `conversation_attachments`, `conversation_queued_turns`, `conversation_notes`, `conversation_run_notes`, `conversation_run_reservations`, `conversation_run_resets`, `conversation_run_ran_out`, `conversation_run_ends`

**Functions (72):**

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
- `stop_open_handovers`
- `stopped_runs_open`
- `track_run_permission`
- `track_run_question`
- `written_message`

**Triggers (18):** `conversation_message_hand_card`, `conversation_messages_append_only`, `conversation_messages_link_files`, `conversation_messages_newest`, `conversation_messages_restore`, `conversation_notes_append_only`, `conversation_notes_restore`, `conversation_queued_turns_restore`, `conversation_queued_turns_visible_agent`, `conversation_reply_card`, `conversation_reply_end`, `conversation_run_ends_append_only`, `conversation_run_ends_closes_permissions`, `conversation_run_ends_closes_questions`, `conversation_run_ran_out_append_only`, `conversation_run_reservations_visible_agent`, `conversation_run_resets_append_only`, `resolve_waiting_on_reply`

**Policies (7):** `conversation_attachments.conversation_attachments_read`, `conversation_messages.conversation_messages_read`, `conversation_notes.conversation_notes_read`, `conversation_queued_turns.conversation_queued_turns_read`, `conversation_run_ends.conversation_run_ends_read`, `conversation_run_ran_out.conversation_run_ran_out_read`, `conversation_run_resets.conversation_run_resets_read`

## Channels (117)

Guarded by `tests/channels-off.test.mjs`.

**Tables (11):** `channels`, `channel_people`, `channel_agents`, `channel_invitees`, `channel_messages`, `channel_attachments`, `channel_runs`, `channel_permissions`, `channel_notes`, `channel_reads`, `channel_archives`

**Functions (87):**

- `add_general_channel`
- `agent_move_blocked`
- `agent_run_facts`
- `answer_channel_question`
- `answer_channel_start`
- `archive_channel`
- `archived_channels`
- `begin_channel_start`
- `begin_handover`
- `card_archive_stops`
- `channel_agent`
- `channel_agent_list`
- `channel_archive_stops`
- `channel_board_card`
- `channel_can_hand_over`
- `channel_can_show_cards`
- `channel_hand_to_agent`
- `channel_handover_agents`
- `channel_handover_targets`
- `channel_handovers`
- `channel_list`
- `channel_live_run`
- `channel_member`
- `channel_members`
- `channel_mention`
- `channel_mention_in`
- `channel_mentions`
- `channel_mentions_in`
- `channel_message_mentions`
- `channel_permission_waits`
- `channel_person`
- `channel_reply_card`
- `channel_run_card`
- `channel_run_said`
- `channel_run_sessions`
- `channel_runs_due`
- `channel_show_card`
- `channel_sidebar`
- `channel_stoppable`
- `channel_work_stops`
- `claim_invitations`
- `close_channel_run`
- `close_ended_channel_permissions`
- `close_ended_channel_questions`
- `close_handover_answer`
- `close_handover_target`
- `conversation_counts`
- `conversation_list`
- `create_channel`
- `create_channel_inviting`
- `decide_channel_permission`
- `discard_channel_files`
- `guard_card_channel`
- `handover_hand_to_agent`
- `handover_in_channel`
- `handover_in_my_channel`
- `handover_writer`
- `handovers_due`
- `in_channel`
- `keep_archived_channel_people`
- `link_channel_files`
- `mark_channel_hand_done`
- `move_company_profile`
- `pin_channel_run`
- `post_channel_message`
- `read_channel`
- `read_channel_mention`
- `refuse_archived_channel_message`
- `refuse_channel_change`
- `release_channel_start`
- `reply_card_in_channel`
- `reply_card_in_other_channel`
- `reserve_channel_files`
- `restore_channel`
- `retry_channel_run`
- `set_channel_agent`
- `set_channel_invitee`
- `set_channel_person`
- `settle_channel_permission`
- `settle_channel_question`
- `stop_channel_message`
- `stop_channel_work`
- `stop_named_channel_run`
- `stop_open_handovers`
- `stopped_runs_open`
- `track_channel_permission`
- `track_channel_question`

**Triggers (9):** `channel_messages_append_only`, `channel_messages_card`, `channel_messages_link_files`, `channel_messages_not_archived`, `channel_people_not_archived`, `channel_runs_card`, `channel_runs_close_permissions`, `channel_runs_close_questions`, `channel_runs_keep_agent`

**Policies (10):** `channel_agents.channel_agents_read`, `channel_attachments.channel_attachments_read`, `channel_invitees.channel_invitees_read`, `channel_messages.channel_messages_read`, `channel_notes.channel_notes_read`, `channel_people.channel_people_read`, `channel_permissions.channel_permissions_read`, `channel_reads.channel_reads_read`, `channel_runs.channel_runs_read`, `channels.channels_read`

## The Company's old stored choices (17)

Guarded by `tests/old-company-choices-off.test.mjs`.

**Tables (3):** `company_fallback_models`, `company_provider_models`, `provider_names`

**Columns (4):** `agent_profiles.model_choice`, `agent_profiles.learning_mode_choice`, `company_profiles.model_choice`, `company_profiles.learning_mode_choice`

**Functions (7):**

- `company_learning_modes`
- `fallback_model_work`
- `rename_provider`
- `set_agent_learning_mode`
- `set_agent_model`
- `set_company_fallback_model`
- `set_provider_model`

**Policies (3):** `company_fallback_models.company_fallback_models_read`, `company_provider_models.company_provider_models_read`, `provider_names.provider_names_members_read`

## The features ADR 0033 item 6 removes (184)

Guarded by `tests/removed-off.test.mjs`.

**Tables (19):** `agent_rules`, `lead_agent_requests`, `agent_access_requests`, `agent_change_proposals`, `role_permissions`, `agent_requests`, `lead_agent_temperaments`, `invitation_agent_access`, `lead_made_agents`, `work_projects`, `routine_runs_open`, `agent_morning_leases`, `good_mornings`, `good_morning_results`, `routine_results`, `reply_cards`, `stopped_runs`, `agent_handovers`, `note_runs`

**Columns (8):** `members.grant_publishing`, `members.grant_money_figures`, `members.grant_customer_data`, `member_invitations.grant_publishing`, `member_invitations.grant_money_figures`, `member_invitations.grant_customer_data`, `conversations.good_morning`, `conversations.good_morning_day`

**Functions (137):**

- `agent_access_named`
- `agent_access_waits`
- `agent_ask_to_open`
- `agent_change_listed`
- `agent_change_value_valid`
- `agent_move_blocked`
- `agent_propose_change`
- `agent_rules_in_force`
- `agent_run_facts`
- `agent_save_rule`
- `agent_show_card`
- `agent_soul_rules_all`
- `agent_soul_rules_work`
- `agent_write`
- `answer_agent_access`
- `answer_agent_change`
- `answer_agent_request`
- `answer_channel_question`
- `answer_handover`
- `answer_note_start`
- `answer_question`
- `begin_handover`
- `begin_note_start`
- `can_decide_waiting_rule`
- `can_open_agent_for`
- `card_archive_stops`
- `card_wait`
- `channel_hand_to_agent`
- `channel_handovers`
- `channel_run_said`
- `channel_show_card`
- `channel_stoppable`
- `channel_work_stops`
- `claim_agent_change`
- `claim_invitations`
- `close_conversation_run`
- `close_ended_channel_questions`
- `close_ended_run_permissions`
- `close_ended_run_questions`
- `close_handover_answer`
- `close_handover_follow_up`
- `close_handover_target`
- `close_note_run`
- `command_handover`
- `conversation_agent_access`
- `conversation_handover_agents`
- `conversation_handovers`
- `conversation_open_run`
- `conversation_reply_card`
- `conversation_run_said`
- `conversation_stamp`
- `conversation_working_for`
- `decide_agent_rule`
- `decide_permission`
- `drop_morning_lease`
- `edit_work_card`
- `end_handovers_stopped`
- `good_morning_agents`
- `good_morning_night`
- `good_morning_seen`
- `good_morning_waits`
- `good_morning_work`
- `handover_hand_to_agent`
- `handover_in_channel`
- `handover_in_my_channel`
- `handover_not_finished`
- `handover_root`
- `handover_run_stopped`
- `handover_runs_stopping`
- `handover_start_unsure`
- `handover_writer`
- `handovers_due`
- `in_channel`
- `keep_marked_handover_stopped`
- `keep_routine_results`
- `keep_running_routines`
- `lead_agent_profile`
- `lead_agent_temperament`
- `lead_create_agent`
- `lead_hand_to_agent`
- `lead_request_agent`
- `log_agent_morning`
- `mark_channel_hand_done`
- `mark_hand_done`
- `may_ask_lead_for_agents`
- `may_ask_to_open_agents`
- `may_hand_to_agent`
- `may_propose_agent_change`
- `may_show_reply_cards`
- `may_suggest_agent_rules`
- `may_tell_agent_rules`
- `morning_lease_profiles`
- `move_company_profile`
- `note_mentions`
- `note_runs_due`
- `open_conversation_runs`
- `pin_handover_tools`
- `pin_run`
- `postpone_app_card`
- `press_agent_access`
- `queue_conversation_turn`
- `record_good_morning`
- `release_agent_change`
- `release_handover_start`
- `release_note_start`
- `remove_agent_rule`
- `renew_agent_change`
- `renew_morning_lease`
- `reply_card_in_channel`
- `reply_card_in_other_channel`
- `reply_card_waits`
- `reserve_conversation_turn`
- `restore_agent_rule`
- `restore_written_conversation`
- `routine_results_seen`
- `rule_suggestions_sent_to`
- `rule_words`
- `run_tools`
- `screen_hands`
- `set_invitation_agent_visible`
- `settle_channel_question`
- `settle_permission`
- `settle_question`
- `shared_skills_work`
- `stop_card_work`
- `stop_channel_work`
- `stop_conversation_handovers`
- `stop_late_handover_run`
- `stop_named_channel_run`
- `stop_open_handovers`
- `stopped_runs_open`
- `take_morning_lease`
- `track_channel_permission`
- `track_channel_question`
- `track_run_permission`
- `track_run_question`
- `work_audit`

**Triggers (1):** `agent_handovers_marked_stays_stopped`

**Policies (19):** `agent_access_requests.agent_access_requests_read`, `agent_change_proposals.agent_change_proposals_read`, `agent_handovers.agent_handovers_read`, `agent_requests.agent_requests_insert`, `agent_requests.agent_requests_read`, `agent_rules.agent_rules_read`, `good_morning_results.good_morning_results_read`, `good_mornings.good_mornings_read`, `invitation_agent_access.invitation_agent_access_read`, `lead_agent_requests.lead_agent_requests_read`, `lead_made_agents.lead_made_agents_read`, `note_runs.card_agent_visible`, `note_runs.card_agent_visible_write`, `note_runs.note_runs_read`, `reply_cards.reply_cards_channel_read`, `reply_cards.reply_cards_read`, `role_permissions.permission_read`, `work_projects.work_read`, `work_projects.work_write`

## The record of old installs (4)

Guarded by `tests/agent-row-off.test.mjs`.

**Tables (1):** `company_profile_keepers`

**Columns (2):** `hermes_agents.instructions`, `hermes_agents.apps`

**Functions (1):**

- `begin_agent_profile_move`

## The records of a profile's set-up (12)

Guarded by `tests/profile-records-off.test.mjs`.

**Columns (6):** `agent_profiles.tools_confirmed`, `agent_profiles.tools_pending`, `agent_profiles.skills_shared`, `company_profiles.tools_confirmed`, `company_profiles.tools_pending`, `company_profiles.skills_shared`

**Functions (6):**

- `agent_profile_work`
- `company_profile_work`
- `forget_shared_space`
- `record_shared_skills`
- `shared_skills_active`
- `shared_skills_work`

## No switched-off table (unreached by current code) (64)

No switched-off table, check, trigger or policy names these functions: they leave on their own when a clean-up drops them.

**Functions (64):**

- `agent_fields_valid`
- `agent_may_move`
- `agent_move_work`
- `agent_profile_refusal`
- `agents_hidden_from`
- `begin_agent_tools`
- `begin_company_tools`
- `begin_profile_tools`
- `begin_provider_key_change`
- `chat_card_title`
- `conversation_agent`
- `conversation_live_run`
- `conversation_session_marked`
- `conversation_session_missing`
- `conversation_stop_target`
- `end_permission_revoke`
- `extend_permission_revoke`
- `finish_provider_key_change`
- `forget_agent_profile_leftovers`
- `forget_company_profile`
- `hand_turn_message`
- `hermes_profile_address`
- `invite_member`
- `lead_agent_id`
- `lead_key_settle`
- `lead_soul_work`
- `lead_tools_spec_89`
- `log_memory_edit`
- `log_memory_forget`
- `log_memory_reset`
- `log_screen_given_back`
- `log_screen_taken`
- `log_screen_woken`
- `log_skill_change`
- `make_administrator_password_link`
- `manage_hermes_agent_leased`
- `may_open_agent_for`
- `mention_at`
- `move_agent_profile`
- `open_engine_conversation`
- `open_first_conversation`
- `permission_allows_of`
- `permission_allows_valid`
- `permission_revoke_held`
- `record_agent_profile`
- `record_agent_profile_made`
- `record_company_profile`
- `record_company_profile_made`
- `record_lead_soul`
- `record_profile_tools`
- `record_provider_key_change`
- `record_shared_space`
- `record_unfinished_provider_key`
- `release_agent_key_wait`
- `reply_card_text`
- `reply_card_valid`
- `reply_files_valid`
- `reply_hands_files`
- `screen_control_logged`
- `search_fold`
- `set_agent_subagents`
- `settle_provider_key_holds`
- `shared_space_profile`
- `words_of`

## Known offenders (57)

| Kind | Name | Names | Cleared by |
|---|---|---|---|
| function | `add_company_member` | grant_customer_data, grant_money_figures, grant_publishing | #1091 |
| function | `adopt_engine_agents` | tools_confirmed, tools_pending | #1097 |
| function | `agent_face_states` | agent_access_requests, agent_change_proposals, agent_handovers, agent_rules, approval_steps, channel_agents, channel_messages, channel_people, channel_permissions, channel_runs, channels, conversation_run_ends, lead_agent_requests, note_runs, reply_cards, routine_results, routine_runs_open, work_cards, work_comments, work_stages | #1092 |
| function | `agent_key_wait_work` | tools_confirmed | #1097 |
| function | `agent_look_auto` | lead_agent_requests | #1097 |
| function | `agent_look_in_use` | lead_agent_requests | #1097 |
| function | `agent_permission_grants` | channel_permissions, channel_runs, reply_cards | #1094 |
| function | `agent_permission_inflight` | channel_permissions, channel_runs, reply_cards | #1094 |
| function | `agent_permission_sending` | channel_permissions, channel_runs, reply_cards | #1094 |
| function | `agent_work` | agent_handovers, channel_messages, channel_people, channel_runs, channels, note_runs, routine_results, routine_runs_open, work_cards, work_comments | #1092 |
| function | `approval_defaults` | approval_steps | #1091 |
| function | `approval_holds` | approval_steps | #1093 |
| function | `archive_conversations` | agent_handovers, channel_messages, channel_runs, conversation_attachments, conversation_messages, conversation_queued_turns, conversation_run_ends, conversation_run_reservations, reply_cards, stopped_runs, work_cards | #1098 |
| function | `can_see_card` | work_cards | #1093 |
| function | `claim_company_owner_link` | grant_customer_data, grant_money_figures, grant_publishing | #1091 |
| function | `claim_invite_link` | grant_customer_data, grant_money_figures, grant_publishing | #1091 |
| function | `company_agent_models` | model_choice | #1097 |
| function | `complete_setup` | grant_customer_data, grant_money_figures, grant_publishing | #1091 |
| function | `conversation_archive_stops` | agent_handovers | #1098 |
| function | `conversation_title` | conversation_attachments, conversation_messages | #1094 |
| function | `conversation_work_stops` | agent_handovers | #1094 |
| function | `create_company_with_owner` | grant_customer_data, grant_money_figures, grant_publishing | #1091 |
| function | `give_agent_look` | lead_agent_requests, lead_agent_temperaments | #1097 |
| function | `give_made_agent_look` | lead_agent_requests, lead_agent_temperaments | #1097 |
| function | `guard_member` | grant_customer_data, grant_money_figures, grant_publishing | #1094 |
| function | `keep_removed_agent` | agent_handovers | #1091 |
| function | `log_agent_instructions` | instructions | #1094 |
| function | `log_chat_event` | work_cards | #1093 |
| function | `log_conversation_archive` | conversation_attachments, conversation_messages, work_cards | #1098 |
| function | `log_conversations_archived` | agent_handovers, channel_messages, channel_runs, conversation_attachments, conversation_messages, conversation_queued_turns, conversation_run_ends, conversation_run_reservations, reply_cards, stopped_runs, work_cards | #1098 |
| function | `note_member_invitation` | channel_notes, channels | #1091 |
| function | `ready_made_looks` | lead_agent_requests | #1097 |
| function | `refuse_log_change` | work_comments | #1093 |
| function | `restore_conversations` | conversation_attachments, conversation_messages, work_cards | #1098 |
| function | `see_agent_failure` | agent_handovers, channel_messages, channel_people, channel_runs, channels, note_runs, routine_results, routine_runs_open, work_cards, work_comments | #1092 |
| function | `start_engine_conversation` | conversation_attachments, conversation_messages, work_cards | #1094 |
| function | `start_general_read` | channel_messages, channel_reads, channels | #1091 |
| function | `stop_conversation_work` | agent_handovers, channel_messages, channel_runs, conversation_messages, conversation_queued_turns, conversation_run_ends, conversation_run_reservations, reply_cards, stopped_runs | #1094 |
| function | `waiting_list` | agent_access_requests, agent_change_proposals, approval_steps, channel_agents, channel_messages, channel_people, channel_permissions, channel_runs, channels, conversation_run_ends, lead_agent_requests, reply_cards, work_cards, work_stages | #1093 |
| function | `work_defaults` | work_labels, work_stages | #1091 |
| policy | `company_log.card_agent_visible` | work_cards | #1093 |
| policy | `company_log.card_agent_visible_write` | work_cards | #1093 |
| policy | `company_log.channel_archive_rows` | channel_people, channels | #1093 |
| policy | `company_log.company_log_read` | agent_handovers, channel_messages, channel_people, channels, reply_cards | #1093 |
| policy | `waiting_items.card_agent_visible` | work_cards | #1093 |
| policy | `waiting_items.card_agent_visible_write` | work_cards | #1093 |
| policy | `waiting_items.waiting_items_read` | agent_rules, channel_messages, channel_people, channels | #1093 |
| trigger | `agent_look_given` | lead_agent_requests, lead_agent_temperaments | #1097 |
| trigger | `agent_removed_keeps_face` | agent_handovers | #1091 |
| trigger | `companies_general_channel` | channels | #1091 |
| trigger | `company_approval_defaults` | approval_steps | #1091 |
| trigger | `company_log_append_only` | work_comments | #1093 |
| trigger | `company_work_defaults` | work_labels, work_stages | #1091 |
| trigger | `member_guard` | grant_customer_data, grant_money_figures, grant_publishing | #1094 |
| trigger | `member_invitations_note_insert` | channel_notes, channels | #1091 |
| trigger | `member_invitations_note_reopen` | channel_notes, channels | #1091 |
| trigger | `members_general_read` | channel_messages, channel_reads, channels | #1091 |
