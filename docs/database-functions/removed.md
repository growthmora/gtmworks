# The features ADR 0033 item 6 removes (187)

Generated from `supabase/schema.sql`, `supabase/register.json` and `tests/database-offenders.json` by `node scripts/database-functions.mjs write`; never edit it by hand. Back to [the index](../database-functions.md).

Guarded by `tests/removed-off.test.mjs`.

**Tables (19):** `agent_rules`, `lead_agent_requests`, `agent_access_requests`, `agent_change_proposals`, `role_permissions`, `agent_requests`, `lead_agent_temperaments`, `invitation_agent_access`, `lead_made_agents`, `work_projects`, `routine_runs_open`, `agent_morning_leases`, `good_mornings`, `good_morning_results`, `routine_results`, `reply_cards`, `stopped_runs`, `agent_handovers`, `note_runs`

**Columns (8):** `members.grant_publishing`, `members.grant_money_figures`, `members.grant_customer_data`, `member_invitations.grant_publishing`, `member_invitations.grant_money_figures`, `member_invitations.grant_customer_data`, `conversations.good_morning`, `conversations.good_morning_day`

**Functions (140):**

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
- `can_see_card`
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
- `give_agent_look`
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
- `stop_conversation_work`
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
