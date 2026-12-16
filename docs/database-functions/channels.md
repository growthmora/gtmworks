# Channels (104)

Generated from `supabase/schema.sql`, `supabase/register.json` and `tests/database-offenders.json` by `node scripts/database-functions.mjs write`; never edit it by hand. Back to [the index](../database-functions.md).

Guarded by `tests/channels-off.test.mjs`.

**Tables (11):** `channels`, `channel_people`, `channel_agents`, `channel_invitees`, `channel_messages`, `channel_attachments`, `channel_runs`, `channel_permissions`, `channel_notes`, `channel_reads`, `channel_archives`

**Functions (76):**

- `agent_move_blocked`
- `answer_channel_question`
- `archive_channel`
- `archived_channels`
- `begin_channel_start`
- `begin_handover`
- `channel_agent`
- `channel_agent_list`
- `channel_archive_stops`
- `channel_can_hand_over`
- `channel_can_show_cards`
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
- `conversation_counts`
- `conversation_list`
- `create_channel`
- `create_channel_inviting`
- `decide_channel_permission`
- `discard_channel_files`
- `handover_in_channel`
- `handover_in_my_channel`
- `handover_writer`
- `handovers_due`
- `in_channel`
- `keep_archived_channel_people`
- `link_channel_files`
- `mark_channel_hand_done`
- `move_company_profile`
- `permission_allows_valid`
- `pin_channel_run`
- `post_channel_message`
- `read_channel`
- `read_channel_mention`
- `refuse_archived_channel_message`
- `refuse_channel_change`
- `release_channel_start`
- `reply_card_in_channel`
- `reply_card_in_other_channel`
- `reply_card_valid`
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
- `stop_open_handovers`
- `stopped_runs_open`
- `track_channel_permission`
- `track_channel_question`

**Triggers (7):** `channel_messages_append_only`, `channel_messages_link_files`, `channel_messages_not_archived`, `channel_people_not_archived`, `channel_runs_close_permissions`, `channel_runs_close_questions`, `channel_runs_keep_agent`

**Policies (10):** `channel_agents.channel_agents_read`, `channel_attachments.channel_attachments_read`, `channel_invitees.channel_invitees_read`, `channel_messages.channel_messages_read`, `channel_notes.channel_notes_read`, `channel_people.channel_people_read`, `channel_permissions.channel_permissions_read`, `channel_reads.channel_reads_read`, `channel_runs.channel_runs_read`, `channels.channels_read`
