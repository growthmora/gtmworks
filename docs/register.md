# The register of tables and worker loops

Generated from `supabase/register.json` by `node scripts/register.mjs write`; never edit it by hand. `tests/register.test.mjs` fails when the register misses a table of `supabase/schema.sql` or a loop of `worker/index.mjs`, names one they lack, gives an entry no reason, puts a table in no group or in `open` (#1100), calls a table off that no switch-off check lists, misses a switched-off column one lists (#1033, #1090), leaves a loop that copies from the Engine out of ADR 0036's exceptions (#1100), the worker runs a loop the register lists as gone (#1098), or a foreign key from `hermes_agents` to a switched-off table is added, removed or changes its action without the register (#1107).

The move onto Hermes is done when no table is `off` and no loop copies from the Engine without a written reason (ADR 0036 item 3). A table carries one of four groups: people, install, exception, off. Today: **not done**.

## Counts

| Tables | 123 |
|---|---|
| people | 60 |
| install | 9 |
| exception | 9 |
| off | 45 |
| Switched-off columns | 30 |

| Loops | 16 |
|---|---|
| pushes to the Engine | 2 |
| checks and corrects | 8 |
| serves the Activity log | 1 |
| drives Runs | 2 |
| copies from the Engine | 3 |

## Removing an Agent reaches switched-off tables only through foreign keys (13)

gtmworks's own code touches no switched-off table when an Agent is removed (#1091). The database's foreign keys onto `hermes_agents` still do: a `cascade` deletes the removed Agent's rows in that table, a `set null` writes its Agent id to null and keeps the row for the history that reads it. Each key leaves with its table in that table's removal spec (ADR 0036 item 6); none is dropped before (#1107).

| Table | Foreign key | When an Agent is removed |
|---|---|---|
| `agent_access_requests` | `agent_access_requests_agent_id_fkey` | cascade |
| `agent_change_proposals` | `agent_change_proposals_agent_id_fkey` | cascade |
| `agent_change_proposals` | `agent_change_proposals_proposed_by_fkey` | cascade |
| `agent_profiles` | `agent_profiles_agent` | cascade |
| `agent_rules` | `agent_rules_agent_id_fkey` | set null |
| `channel_agents` | `channel_agents_company_id_agent_id_fkey` | cascade |
| `channel_runs` | `channel_runs_agent_id_fkey` | set null |
| `good_morning_results` | `good_morning_results_agent_id_fkey` | cascade |
| `good_mornings` | `good_mornings_agent_id_fkey` | set null |
| `invitation_agent_access` | `invitation_agent_access_agent_id_fkey` | cascade |
| `lead_made_agents` | `lead_made_agents_agent_id_fkey` | set null |
| `routine_results` | `routine_results_agent_id_fkey` | cascade |
| `routine_runs_open` | `routine_runs_open_agent_id_fkey` | cascade |

## Tables: people (60)

| Table | Why it exists | Switched-off columns |
|---|---|---|
| `addon_erasures` | Which Administrator asked to delete a Company's data of an Add-on; the Add-on erases it as its own role and marks it (#1367, ADR 0045). |  |
| `addon_person_erasures` | Who deleted their account, so each Add-on erases the rows that are theirs alone as its own role and marks it (#2086, ADR 0045). |  |
| `plan_board_file_drops` | A Plan board file no row names, until it is gone from the install's storage: one a person sent, until the Add-on makes its row, and one whose attachment or sticker was deleted or erased, which the worker deletes (#1375). |  |
| `plan_board_file_writes` | A Plan board file a row names that is not in the install's storage yet, until the worker writes it there: a copy of another of the Company's files, made with a copied Plan card's description images, or a description image carried from the Add-on's schema (#1719). |  |
| `plan_board_mentions` | Which Member mentioned which Agent in which Plan card comment, and the Run gtmworks started for it: its session, when it started and ended, and the hash of the grant its tools carry (#1384, ADR 0045 item 4). |  |
| `plan_board_acts` | Which Member asked the Company's main Agent for which AI act on a Plan card (summarise, a checklist, a cover image, a card from an image), and the Run gtmworks started for it: its session, when it started and ended, and the hash of the grant its tools carry (#1385, ADR 0045 item 5). |  |
| `agent_looks` | An Agent's Look: its face's colours and features, which only gtmworks draws. |  |
| `agent_permission_allowed` | Who allowed an Agent's command for good from a Conversation (#166): the entry is the Engine's, the person's choice is gtmworks's. |  |
| `agent_reader_marks` | What each person did that changes an Agent's face for them alone: since when they saw its last failure, and when they last opened its chat. |  |
| `companies` | Each Company: its name, its address and its work mode, the root every other row hangs from. |  |
| `company_addons` | Whether an Add-on is on for a Company, and which Administrator turned it on or off (#1367, ADR 0045). |  |
| `company_audit` | Each rename of a Company, with who renamed it, copied into the Activity log. |  |
| `company_knowledge_edits` | The text before and after each Company knowledge edit (#3996), readable only by Roles that may read the knowledge; the Activity log keeps that the edit happened and older edits say the earlier text was not kept. |  |
| `company_link_agents` | The Agents an invited person will see beside the main Agent, moved onto the Member when the link is used. |  |
| `company_guests` | A Guest of a Company: a person with no Role there whom a board Admin invited to its Plan boards, since when, by which link, and when an Administrator removed them (#1371). |  |
| `company_links` | An invite or password link to a Company: who made it, its Role, when it ends and whether it was used; only its hash is kept. |  |
| `company_log` | The Activity log: every change in a Company, by a Member, an Agent or gtmworks, with who and when (#11). |  |
| `company_owner_links` | The first-Administrator link of a Company made with no named Owner (ADR 0019): an invitation, held by its hash. |  |
| `conversation_archives` | Each archive and restore of a Conversation, with who did it: the source of its Activity log row. |  |
| `conversation_label_marks` | Which of a person's own labels a Conversation is under (#3908): a person's own arrangement, as many labels as they choose; follows the label and the Conversation when either is deleted. |  |
| `conversation_labels` | Each person's own coloured labels on their Conversations in a Company (#3908): a name and one of the faces' eight colours, kept for them alone, so their laptop and phone show the same. |  |
| `kanban_cards` | The row gtmworks keeps beside a Task of the Engine's board to say who made it (#2155, ADR 0050). |  |
| `member_agent_access` | Which Agents beside the main one a Member is shown and may talk to (#15). |  |
| `member_audit` | Each change to a Member (joined, Role changed, removed), kept as the source of its Activity log row. |  |
| `member_invitations` | An invitation to a Company by email, with the Role the person will have. | `grant_publishing`, `grant_money_figures`, `grant_customer_data` |
| `member_notes` | A Member's note to the Agents of a Company, how they like to work in their own words: only that Member reads or writes it. |  |
| `outside_assistant_door` | The key /mcp shows the database's API with an Outside assistant's token, which the API takes from nowhere else (ADR 0051); made with the install's database and read by the server alone. |  |
| `outside_assistant_uses` | When an Outside assistant last acted for a person, so their account page says when (ADR 0051); the grant itself stays in Supabase Auth. |  |
| `member_activity` | When a Member was last active in a Company, written at most once in five minutes, so Settings › Members can say when each Member was last seen (#3704). |  |
| `members` | Who belongs to which Company, and with which Role. | `grant_publishing`, `grant_money_figures`, `grant_customer_data` |
| `people` | Each person who signs in: their name, their language and their account. |  |
| `figure_presses` | Who pressed for one of a Company's figures, and when (#5940): switched on, put in place, declined, switched off, a Target or who looks after it. The figure and the number are the plugin's, in the Engine. |  |
| `numbers_layouts` | How a Company lays out its Numbers page (#4202): its tiles in their order and those taken off it, the same for every Administrator and Manager. |  |
| `open_tabs` | Which chats and boards a person has open as tabs in a Company (#5795), kept for them alone so their next device has them: addresses in their order, never a title, and gone with their place in the Company. |  |
| `sidebar_views` | Each person's own view of the sidebar in a Company (#3426): how their Conversations and projects are sorted, grouped and filtered, and which sections show, in which order, folded or not, so every device shows the same. |  |
| `team_chat_answers` | Who answered an Agent's question or Permission request in its team chat (#2083): the Member, the Engine's id of the prompt and of the Bot Chat session it was answered in (#3122), and no text of the chat, the question or the answer. |  |
| `team_chat_awaited` | Who is still to be told of which message of an Agent's team chat (#5132): its writer, the Members it mentions, the Engine's ids of its Run, its send and the requests told already, and since when; no text of the chat, and the row goes once everyone is told. |  |
| `team_chat_mentions` | Who mentioned whom in an Agent's team chat, and whether they saw it (#5084): the two people, the number the page draws the message by, which of the message's mentions it is and when the message was written; no text of the chat. |  |
| `team_chat_opens` | When each Member last opened each Agent's team chat (#1028), so the sidebar marks a chat with a newer message: no message, text or session of the chat. |  |
| `team_chat_reactions` | Who reacted to which message of an Agent's team chat, and with which of the six (#5083): the Member, the number the page draws the message by, whether the Agent wrote it, and the send key of the message it was told with; no text of the chat. |  |
| `team_chat_stops` | Who stopped a Turn of an Agent's team chat (#2082): the Member, the Turn's execution generation and the Engine's id of the Bot Chat session it was stopped in (#3122), and no text of the chat. |  |
| `team_chat_writers` | Who wrote each message a person sends in an Agent's team chat (#1027): the Engine's delivery id and the Member, and no text of any message. |  |
| `waiting_items` | "Waiting on you": what is addressed to one Member, by kind, until they act where it came from. |  |
| `company_alerts` | That a Company's Administrators were told of a fault that stopped its Agents: which fault, in which words, when, and when it was over, one open row per fault (#4438), who marked a failed request from outside handled (#4440), and that one Administrator was told that a Routine used the whiteboard they let it use, or changed since (#5427). Whether an account works, and what an App, a Routine or a request did, is read from the Engine each time and is not here. |  |
| `push_subscriptions` | The browsers a person allowed to show their notifications on their computer or phone, by the browser's own push: the Plan board's, and, with the Plan board on or off, an Administrator's alerts (#4439) and that an Agent answered (#5081). They were the Plan board Add-on's own rows before. |  |
| `company_alert_reads` | Which Administrator read which alert; reading one never ends it (#4438). |  |
| `conversations` | Each Conversation, which is about people: whose it is, with which Agent, and the Engine session it is; its archived mark is that session's own, and who archived or restored it is conversation_archives's (#1098). last_message_at lets the unread mark be drawn without waiting on the Engine (ADR 0030); its Turn is held by gtmworks's server, never on the row (#1511); agent_name and kept_agent_id are how history shows a Conversation's Agent. pinned_at and read_at are its person's own pin and the last time they read it (#1479): unread is the session's last activity newer than read_at. snoozed_until and snoozed_at are its person's own snooze of it (#3909): hidden until snoozed_until, or back early when the session's last activity is newer than snoozed_at, read when the list is drawn. | `good_morning`, `good_morning_day`, `model`, `model_before`, `archived_at`, `archived_by`, `session_archived`, `session_mark_after`, `session_missing_since` |
| `conversation_writers` | Who wrote each person's message in a Conversation (#3903), joined to the Engine's message by the send key (#2755), its own uid (#4482) or its row number; the message's words are never kept. |  |
| `hermes_agents` | Each Agent of a Company, which is about people: its name as people see it, who may talk to it, who asked for it and when, the mark of the main Agent, and the name of its profile, named nowhere else (#1097). Its About is the Engine profile's description, kept in the Engine only (#2104, #2317). Its instructions, apps and template are read by no product code. | `instructions`, `apps`, `template` |
| `whiteboards` | The whiteboards people build in Work: who made each, whether it is shared with the Company, which way its map grows, its newest change and when it was last opened; nothing on one is Engine data (#5050, ADR 0091). |  |
| `whiteboard_items` | Each thing on a whiteboard by its kind: where it hangs, its place when a person put it there by hand, its words, note, link and colour, and the change that wrote it last (#5050, ADR 0091). |  |
| `whiteboard_agent_changes` | The changes Agents made to people's whiteboards: the key that makes each happen once and its turn, and for a board's last turn alone what each thing was before it, so a person takes the turn back in one press (#5051, ADR 0092). The Engine knows the tool call, never what was on the board. |  |
| `whiteboard_marks` | Each time a person agreed to, kept or stopped a Goal, a Strategy or a Decision on a whiteboard: who, when, to which words, why it was stopped, who owns it and the day it is looked at again (#5241, ADR 0095). The Engine knows none of it. |  |
| `standing_permissions` | What an Administrator allowed an Agent in the Routines they picked: one whiteboard, to read or to change, their own words on when to act, who gave it and when it was last used (#5427, ADR 0100). Not what a Routine may do in general: the Engine keeps its Routines and its own approvals. |  |
| `standing_permission_routines` | The Routines an Administrator picked for a standing permission, each by its id with a print of what it ran when they allowed it, never what it says (#5427, ADR 0100). |  |
| `standing_permission_runs` | What each Run did on a whiteboard under a standing permission, by the nodes' ids, until its one line is in the Activity log; gone two days after (#5427, ADR 0100). |  |
| `agent_questions` | What an Agent, or an Outside assistant the person signed in (#5561, ADR 0107), asked one person and left in their Inbox: its words as they were given to the tool, who it is for, the chat or the assistant it came from, the day it closes with nothing done, and how it ended (#5559, ADR 0103). No message of the Engine's is copied; the Engine's own question ends with its Turn and is not kept here. |  |
| `whiteboard_image_drops` | Whiteboards deleted for good whose images the worker still has to take out of the install's storage (#5052, ADR 0092). |  |
| `screen_notes` | Screen notes a Member left about gtmworks itself: the words, what they pointed at, page, viewport, version, errors, picture, who said it, who approved it, what became of it and when (#4104, ADR 0077). |  |
| `screen_note_picture_drops` | Screen note pictures a deleted, erased or expired note let go of, waiting for the worker to remove them from the private bucket (#4104). |  |
| `agent_pauses` | Who paused a Company's Agents, or one of them, when and why, as last read beside the Engine's own stop (agent/estop.py), which holds the Agents; and how far its presses and lifts are in the Activity log (#5938, ADR 0105). |  |

## Tables: install (9)

| Table | Why it exists | Switched-off columns |
|---|---|---|
| `company_app_sign_ins` | An App's sign-in a person started for a Company, so its answer is handed on only for that sign-in and that person. |  |
| `company_engines` | Each Company's Engine: where it answers and the key gtmworks reaches it with. |  |
| `good_morning_switches` | That the first start after #1030 turned on "send the result to the team chat" for the Good morning job of each Company there was at the update, or found none, so it is done once and a switch a person turns off afterwards stays off. |  |
| `unshared_profiles` | The profiles the previous release made but had not pointed at the Company's shared Skills folder when the update stopped it, listed once by the update's cutover, each marked once the first start after the update shared it (#1074), so it is shared once and a line an Administrator removes afterwards stays removed. |  |
| `install_owner` | Which account is the install owner, the one person who reaches the Engine's own dashboard (#915). |  |
| `install_updates` | Update now: that the install owner asked for an update, what the host's updater did, and the install owner's two switches (#443, #917). |  |
| `install_addons` | Each Add-on of the official catalogue on this install: its version running, and the Administrator's last install or update request and how the host's updater ended it (#1367, ADR 0045). |  |
| `setup_claim` | That first run is done for this install, so deleting product rows never reopens setup. |  |
| `company_profiles` | The worker's record that a Company's first profile, the main Agent's, is made in its Engine, which the one loop that makes it reads (#1057), and the mark of the start-time soul upgrade (lead_soul_checked). Its set-up flags and its model, sub-agent and learning-mode choices are switched off (#1097). | `tools_confirmed`, `tools_pending`, `skills_shared`, `model_choice`, `learning_mode_choice`, `subagents` |

## Tables: exception (9)

| Table | Why it exists | What lets it go |
|---|---|---|
| `agent_key_waits` | An Agent waiting for its own profile to receive the Company's Provider keys before it starts (#660), or, in a Company holding no key, for a removed key a worker pass wrote after the removal to be taken from it (#1152). | When a Provider's API key can be kept once by the Engine for every profile (probe #936). |
| `agent_permission_revoked` | Each entry a revoke took out of an Agent's profile, and when, so a grant older than that revoke names no one and is never written back by a later one (#166). | When the Engine's settings route can remove one entry, or writes the list with a version. |
| `agent_permission_revokes` | The hold a revoke of a standing permission takes on its Agent while it reads and writes the list, and an Always allow from a Conversation takes while it is delivered, so no other revoke runs and no Always allow gtmworks delivers is handed to the Engine meanwhile (#166, #1125). | When the Engine's settings route can remove one entry, or writes the list with a version. |
| `company_key_holds` | Whether a Company holds a Provider's API key, and whether a copy of it into the profiles is changing or uncertain. | When a Provider's API key can be kept once by the Engine for every profile (probe #936). |
| `company_key_unfinished` | The profiles a Provider key's copy has still to reach, so an interrupted copy is finished. | When a Provider's API key can be kept once by the Engine for every profile (probe #936). |
| `held_agent_changes` | A memory or Skill change held until the Engine confirms it, so the Activity log gets its row (#370). | When the Engine logs a memory or Skill change itself, or gtmworks reads it from the Engine's own record. |
| `agent_setting_owed` | An Activity log row a setting save owes: the Engine took the change and the row was not written, so the next save of that setting completes it (#1545). | When that setting's row is written, or the next save of the setting replaces the owed value. |
| `provider_order` | The Owner's order of a Company's Provider accounts, their switches and names. | When the pinned Engine keeps a "held but not used" state, reorders its pool by a route and takes a name at a sign-in. |
| `company_shared_spaces` | That a Company's shared Skills space is made, and the profile it names, which the Provider keys' copy reads (company_key_profiles, agent_key_wait_work). Its seen_at is read by no product code since #1057: the space is made once with its Company knowledge, and every profile reads it through what was written into it as it was made. | When a Provider's API key can be kept once by the Engine for every profile (probe #936). |

## Tables: off (45)

| Table | Why it exists | Switched-off columns | Guarded by |
|---|---|---|---|
| `agent_access_requests` | The request queues, removed by ADR 0033 (#930). |  | `tests/removed-off.test.mjs` |
| `agent_change_proposals` | The request queues, removed by ADR 0033 (#930). |  | `tests/removed-off.test.mjs` |
| `agent_requests` | Stopped two clicks on the old board's «ask an Agent» from making two Cards (agent_write); nothing writes it since the old board was switched off (#846). |  | `tests/removed-off.test.mjs` |
| `agent_rules` | The rule record, removed by ADR 0033 (#929). |  | `tests/removed-off.test.mjs` |
| `channel_agents` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `channel_archives` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `channel_attachments` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `channel_invitees` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `channel_messages` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `channel_notes` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `channel_people` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `channel_permissions` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `channel_reads` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `channel_runs` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `channels` | Channels, switched off (#921, #922). |  | `tests/channels-off.test.mjs` |
| `company_fallback_models` | A Company-wide choice that is applied, not stored (#935). |  | `tests/old-company-choices-off.test.mjs` |
| `company_provider_models` | A Company-wide choice that is applied, not stored (#935). |  | `tests/old-company-choices-off.test.mjs` |
| `conversation_attachments` | The old Conversation record, switched off when a Conversation's messages became the Engine's alone (#883). |  | `tests/old-conversation-off.test.mjs` |
| `conversation_messages` | The old Conversation record, switched off when a Conversation's messages became the Engine's alone (#883). |  | `tests/old-conversation-off.test.mjs` |
| `conversation_notes` | The old Conversation record, switched off when a Conversation's messages became the Engine's alone (#883). |  | `tests/old-conversation-off.test.mjs` |
| `conversation_queued_turns` | The old Conversation record, switched off when a Conversation's messages became the Engine's alone (#883). |  | `tests/old-conversation-off.test.mjs` |
| `conversation_run_ends` | The old Conversation record, switched off when a Conversation's messages became the Engine's alone (#883). |  | `tests/old-conversation-off.test.mjs` |
| `conversation_run_notes` | The old Conversation record, switched off when a Conversation's messages became the Engine's alone (#883). |  | `tests/old-conversation-off.test.mjs` |
| `conversation_run_ran_out` | The old Conversation record, switched off when a Conversation's messages became the Engine's alone (#883). |  | `tests/old-conversation-off.test.mjs` |
| `conversation_run_reservations` | The old Conversation record, switched off when a Conversation's messages became the Engine's alone (#883). |  | `tests/old-conversation-off.test.mjs` |
| `conversation_run_resets` | The old Conversation record, switched off when a Conversation's messages became the Engine's alone (#883). |  | `tests/old-conversation-off.test.mjs` |
| `invitation_agent_access` | The Agents an invitation by email would show; nothing writes it since invite links keep them (company_link_agents). |  | `tests/removed-off.test.mjs` |
| `lead_agent_requests` | The request queues, removed by ADR 0033 (#930). |  | `tests/removed-off.test.mjs` |
| `lead_agent_temperaments` | The temperament Lead gave an Agent it was about to make; nothing writes it since the main Agent makes Agents with the Engine's own tool. |  | `tests/removed-off.test.mjs` |
| `lead_made_agents` | The Conversation an Agent made the old way was asked for in; nothing writes it since the main Agent makes Agents with the Engine's own tool (#884). |  | `tests/removed-off.test.mjs` |
| `provider_names` | A Company-wide choice that is applied, not stored (#935). |  | `tests/old-company-choices-off.test.mjs` |
| `role_permissions` | The Grants, removed by ADR 0033 (#931). |  | `tests/removed-off.test.mjs` |
| `agent_handovers` | The Handover, removed by #1031 (spec #1017): Agents message each other from their team chats. |  | `tests/removed-off.test.mjs` |
| `agent_morning_leases` | The lease an Owner or a Manager took while the Good morning job was settled on the main Agent, switched off by #1030 (spec #1017): Good morning is a Routine of the main Agent. |  | `tests/removed-off.test.mjs` |
| `agent_profile_leftovers` | A removed Agent's profile kept in the Engine, by name, so removing a Provider key still reached it, switched off by #1099: removing an Agent deletes its profile in the Engine, and its trigger is gone. |  | `tests/agent-profile-leftovers-off.test.mjs` |
| `agent_profiles` | Named each Agent's own profile a second time, switched off by #1097: the Agent's own row names it (agent_own_profile), and adopting an Agent the main Agent made writes only that row. | `tools_confirmed`, `tools_pending`, `skills_shared`, `model_choice`, `learning_mode_choice`, `subagents` | `tests/agent-profiles-off.test.mjs` |
| `company_profile_keepers` | Which Agent keeps its Company's profile after the first move to profiles of their own (#121), switched off by #1058: no Agent is moved between profiles, and the Agent on a Company's own profile is named from the Engine's own rule (company_profile_agent). |  | `tests/agent-row-off.test.mjs` |
| `good_morning_results` | The Routine results a morning's message was drawn from, switched off by #1030 (spec #1017): Good morning is a Routine of the main Agent, its result in the team chat. |  | `tests/removed-off.test.mjs` |
| `good_mornings` | Each morning's Good morning message and the Conversation it opened for each Member (#183), switched off by #1030 (spec #1017): Good morning is a Routine of the main Agent, its result in the team chat. |  | `tests/removed-off.test.mjs` |
| `note_runs` | The one Run of a note that called an Agent; nothing reads it since the Handover's code, its last reader, went (#1031). |  | `tests/removed-off.test.mjs` |
| `reply_cards` | The cards gtmworks's own tools stored under a reply, switched off by #1059 (spec #1054): a Run carries no tool of gtmworks's, and a Conversation draws only the Engine's own question and permission request from the live turn. |  | `tests/removed-off.test.mjs` |
| `routine_results` | Each finished run of a Routine, once copied from the Engine by the Good morning pass, switched off by #1030 (spec #1017): the Engine delivers a result into the team chat, and no product code reads the copy since #1092 (spec #1089). |  | `tests/removed-off.test.mjs` |
| `routine_runs_open` | Which Routines each Agent's profile runs now, copied from the Engine every 15 seconds for its face (#699), switched off by #1035 (spec #1032): the web server reads the Routines from the Engine when a screen asks, and holds them in memory. |  | `tests/removed-off.test.mjs` |
| `stopped_runs` | A Run that Stop found still open, so its handing on does nothing when it closes; nothing reads it since the Handover went (#1031), switched off by #1059 (spec #1054). |  | `tests/removed-off.test.mjs` |
| `work_projects` | The Projects page's projects, a name, a goal and a status, removed by #1034 (spec #1032): a project is the name on a Card, which the Engine keeps. |  | `tests/removed-off.test.mjs` |

## Tables of the Add-ons

An Add-on's tables are made by its own migrations in its own schema when its container starts (ADR 0045 item 2), so they are not in `supabase/schema.sql`, and are not listed here: each one's reason is its comment, `comment on table`, in the Add-on's migrations (`addons/<add-on>/migrations/`, #1821), so a feature that makes a table edits no shared list. `tests/register.test.mjs` fails a table an Add-on's migrations make with no reason. In the database, `\dt+ <schema>.*` shows them with their reasons.

## Worker loops (16)

| Loop | Kind | What it does | Why it copies |
|---|---|---|---|
| Hermes | pushes to the Engine | Makes each new Company's shared space, with its Company knowledge empty and locked, and its first profile, with the Run key, the start folder, the shared Skills line and its lock, once the Company's Engine answers; and attaches a Company with no Agent to it (#1057). It then gives that profile the time zone of the browser that made the Company, held on the Company's row until then (#4341). Nothing else: it writes no tools and confirms nothing, and a profile the Engine lost is not made again (#1058). |  |
| Card rows | checks and corrects | Forgets the row kept beside a Card whose task is gone from its Company's Engine (#836). |  |
| Conversation rows | checks and corrects | Forgets a Conversation's row whose session is gone from its Engine (#881). |  |
| Conversation branches | checks and corrects | Adopts a branch's Engine copy left with no Conversation row, as when its row's write was refused or interrupted, by making the missing row for its parent's person and Agent (#1694). |  |
| Made Agents | copies from the Engine | Adds to the Company's list an Agent the main Agent made with the Engine's tool that no Conversation saw made, and writes each act of its team tools into the Activity log that the Conversation did not see (#885, #1134). | A written exception of ADR 0036 item 3 (#1100): an Agent needs its row in gtmworks for what is about people (its Look, who talks to it, who asked for it), and the pinned Engine tells nobody when its tool made one; the Activity log of an act the main Agent carried out is about a person, and the Engine's plugin keeps the act until gtmworks writes it. It goes when the Engine reports a made profile and tells gtmworks its acts. |
| Provider accounts | copies from the Engine | Gives each Company's Engine its subscription accounts in the Owner's order, and copies each move the Engine made from one account to the next into the Activity log once (#621). | The Engine keeps only its last 100 moves and logs none of them for a person; a written exception of ADR 0036, it goes with the edits of item 7 once Hermes takes them. |
| Company alerts | checks and corrects | Asks each Company's Engine once a minute whether an AI account stopped with no other to take over, raises one alert for its Administrators when it did and ends it when the fault is over (#4438). Each new alert is then sent once to the browsers they turned notifications on in (#4439). | The Engine tells no person that an account failed, and nobody need be on a page when it does. |
| Held changes | serves the Activity log | Logs once a memory or Skill change whose log the app could not write (#370). |  |
| Plan board files | checks and corrects | Writes to the install's storage the Plan board files a row names that wait to be, a description image's copy or one carried from the Add-on's schema (#1719), then deletes from it the Plan board files no row names: those whose attachment, sticker or description image was deleted or erased, and those sent that no row took within ten minutes (#1375, #1367). |  |
| Plan board mentions | drives Runs | Starts the Run of each Agent a Member mentioned in a Plan card's comment, through the one way to the Engine, with a grant its three tools carry for that board and that card, and closes it once the Engine says the Run ended, taking the grant back (#1384). |  |
| Plan board acts | drives Runs | Starts the main Agent's Run for each AI act a Member asked on a Plan card, through the one way to the Engine, with a grant its tools carry for that board and that card or list, and closes it once the Engine says the Run ended, taking the grant back (#1385). |  |
| Agent key waits | pushes to the Engine | Starts an Agent waiting for its Company's Provider keys once its profile has them (#660), the exception for Provider keys. It moves no Agent between profiles (#1058) and makes no profile: the make-Agent tool writes an Agent's own settings once, as it makes the profile (#1057). |  |
| Whiteboard images | checks and corrects | Empties the private bucket's folder of each whiteboard deleted for good (#5052). |  |
| Standing permission lines | checks and corrects | Writes the Activity log's line of a Routine's Run that used a standing permission and whose end the Engine never told, a day after its last call (#5427). |  |
| Screen note pictures | checks and corrects | Drops each Screen note picture thirty days after its note went live or closed, its words kept, and removes from the private bucket the pictures a deleted note, account or Company let go of (#4104). |  |
| Agent pauses | copies from the Engine | Keeps what each Engine says of its Companies' Pauses, for the line on every screen, one Activity log line of each press and lift, and the alert when a main Agent paused the Agents by itself; it holds and lifts nothing (#5938). | A written exception of ADR 0036 item 3 (#5938): who paused, when and why is about people, and the Engine tells nobody when the main Agent paused or lifted in a Run no screen follows. What holds the Agents is the Engine's own stop; of gtmworks's own starters only the one of a Plan board rule's mention reads this copy. It goes when the Engine tells gtmworks of a press and a lift. |

## Worker loops gone (2)

| Loop | What it did | What took its place |
|---|---|---|
| Conversation archive marks | Gave each archived or restored Conversation's session the same mark in its Engine once the Engine answered (#674), from gtmworks's own copy of the mark. | #1098: archiving and restoring write the mark in the Engine at the click, for each Conversation chosen, and the person is told each one the Engine did not take; gtmworks keeps no copy to carry (docs/engine-probes/session-archive.md). |
| Held Conversation Runs | Lets go of a Run a Conversation's row holds once the Engine says it ended (#882). | #1511: a Conversation's Turn runs on the Engine's socket, held by gtmworks's server process from its start to its end whether or not a page is open (ADR 0046 item 2); its row holds no Run to let go. |
