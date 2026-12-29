# How much of Hermes's Bot Mode can gtmworks use with no Desktop? (#969, #1026, #1027, #1052)

> Read with [team-chat-viewer](team-chat-viewer.md) (2026-11-30): "a Bot Chat turn streams nothing live and cannot be stopped" is true of the Run that carries a message, which is what this probe read. The turn's Steps and its Stop are on the session, for a viewer attached on the gateway's socket.

**Most of it, but not the two questions the team chat rests on.** With no Desktop program and no shell in the
Engine's container, the Engine's own routes mark a profile as a Bot, make its one permanent Bot Chat, run people's
turns in it one after the other, put a Routine's result in it by itself, and carry one Agent's message to another and
the reply back, all under the install's managed `ssh` terminal backend. Three things are missing, and gtmworks would
have to supply each one: the Engine keeps no person's name; a Bot Chat turn streams nothing live and cannot be
stopped. One more answer is usable only with a named
change: a team chat turn waits on a person only when a viewer is attached, and gtmworks would have to be that viewer.
**A client on the management listener's socket, the one gtmworks already uses, is not that viewer** (#1052, question
10): the standalone dashboard is a separate process from the gateway that runs the turn, so it sees no prompt, a
question is still declined at once and a flagged command still waits and is refused, and neither `clarify.respond` nor
`approval.respond` settles anything there. The viewer must be attached inside the gateway process, whose ticket-gated
native socket only the Desktop, the CLI and a process inside the Engine can open; the fallback is gtmworks's plugin.
Nothing keeps an Agent from starting work on a profile that is no Agent, and by Omar's decision (vault decision 0095)
no limit is added: the one harm that matters, a rewritten Company knowledge, is closed by the Engine's own lock on the
Skill in the shared space (question 9).

| Part | Verdict | Why |
| --- | --- | --- |
| The shared permanent chat, with names | **usable with a named change** | The Engine makes, keeps and queues one Bot Chat per Agent (questions 1, 2, 4). It keeps no person's name (question 3): gtmworks keeps one row per message, the Run's `delivery_id` and the Member. A Bot Chat turn's event stream carries only `run.completed`, so the screen reads the turn from the session, and Stop cancels the Run while the turn still finishes. |
| A Routine's result in the chat | **usable as shipped** | `deliver: bot-chat` in place of `deliver: local` (question 5). The result arrives as a Bot Chat turn within one housekeeping tick (60 s) of the run, and the Agent answers it. `[SILENT]` leaves nothing. A failure notice arrives in the same chat as a `diagnostic` turn. Each result costs one more model turn: the Agent's answer to it. |
| Agent-to-Agent messages | **usable as shipped** (since v1.1.0) | `message_agent` is delivered and answered under the managed backend (question 6), because its delivery runs on the Engine and never in the Work sandbox. The reply is written into the sender's Bot Chat at once, and the Engine wakes the sender to act on it. On v0.23.0 nothing did, and gtmworks started that Run itself (#1031) until #4864. |
| A team chat turn that needs a person | **usable with a named change** | A question is refused at once when no local viewer is attached; a flagged command waits `approvals.timeout` (300 s) and is denied; the Run's own `/clarify` and `/approval` routes answer 409 `not_found` for a Bot Chat turn. With a viewer attached (the Desktop or CLI, over the Engine's gateway socket) the turn waits and the person answers. **The management listener's socket is not that viewer** (question 7f): gtmworks can only be one through its own plugin, which runs inside the Engine. |
| A message to a profile that is no Agent | **no limit, by decision** | `message_agent` is live on the whole install once any profile is marked. The root profile and the Company's shared space are valid targets, and the shared space's missing Run key does not stop it. Hiding is presentation; the target's instructions only reach its prompt; the protocol switch is the sender's; only deleting the profile from the live roster stops a delivery (question 8). Omar decided to add no limit (vault decision 0095), and on 2026-12-23 changed it for the root profile alone: gtmworks's plugin refuses a message there ([ADR 0082](../adr/0082-an-agent-is-told-where-it-is-read-and-the-engine-itself-is-no-teammate.md), `chat-surface.md`); the one harm that matters is closed by the lock below. |
| The Company knowledge in the shared space | **locked** | The Skill is locked on the shared space itself with the Engine's own lock (`PUT /api/skills/lock?profile=cs-…`), as each Agent's profile locks the copy it reads. A message to the space is delivered, its turn is offered `skill_manage`, and the rewrite is refused by the lock, the Skill unchanged (question 9). |

Measured on 2026-11-29 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`. The Engine runs with
the install's managed configuration mounted where the template mounts it (`scripts/engine-managed.yml`,
`engine-managed.env` and the file-sync hook), and its terminal reaches a Work sandbox of the install's own sandbox
image over the `ssh` backend, as an install's does. The probe speaks only to the Engine's own routes: the Run API,
the management listener's REST routes and its JSON-RPC socket `/api/ws`, the Engine's local gateway socket (through
its own `hermes_cli/gateway_client.py` client, the path the Desktop and CLI use) for the person's side of a prompt,
and the fake model's record of what each request carried (its tools, its system prompt's `## ` headings and roster
lines, and its user messages). `person.py` runs inside the Engine's container because that socket is local to it.

Run it again with `sh docs/engine-probes/bot-mode/run.sh` (about six minutes). It stands up the throwaway Engine of
`docs/engine-probes/engine-stack/` (#823) and the sandbox, runs `bot-mode/probe.mjs`, prints the lines in section 5
and removes everything it made. An answer other than the recorded one exits non-zero. `KEEP=1` leaves the stack up.
On a rootless Docker, which gives an `--internal` network no host route, run it as
`STACK_PUBLISH=1 STACK_INTERNAL=0 sh docs/engine-probes/bot-mode/run.sh`: the stack publishes its Engine and fake
model on loopback, and the readiness check runs on the host.
The key the Engine reaches the sandbox with is copied into the Engine's data volume from the host, as the install
does; every question is asked on the Engine's routes, and the person's side is taken on the Engine's own gateway
socket.

# 1. What the Engine answered

Profiles `alpha` and `beta` are marked as Bots; `gamma` is left unmarked. `sender`, `switch-sender` and `gate-sender`
are made for question 8; the shared space is `cs-<32 hex>`, made as gtmworks makes it (`POST /api/profiles` with
`no_skills`, no Run API key) and given a SOUL of its own before its first turn.

| Question | What was asked | Answer |
| --- | --- | --- |
| 1. Making a Bot Chat | `POST /api/auth/ws-ticket`, then on `/api/ws` the JSON-RPC `profiles.configure {name, ui_meta: {"hermes-bots": {title}}, description}`; then `POST /p/alpha/api/sessions {title: "Bot Chat"}` on the Run API | **Yes, with no Desktop and no shell.** `profiles.configure` writes `ui_meta`, its revision and the description into the profile's `profile.yaml` (read back by `profiles.list`). The create answers 201 with a `local-…` session (`source cli`, `user_id api-peer`), which `profiles.list` then names as the profile's `canonical_session`. A second create answers 400 `invalid_title`. A create that carries anything but `title` and `source` (a system prompt, say) answers 400 `bot_chat_parameters_unsupported`. No REST route writes `ui_meta`: the socket is the one way. |
| 2. A turn in it | `POST /p/alpha/v1/runs {input, session_id: <Bot Chat>}`; the session read back with `GET /api/sessions/<id>` and `/messages?order=oldest`; the Run's `GET …/events`; `POST …/stop` mid-turn | **Yes, it is a Bot Chat turn.** The Run completes in that session and answers a `delivery_id`: it was admitted to the Bot Chat's own queue. The model is offered `message_agent` and a "Messaging other agents" section listing the roster (`@hermes`, which is the root profile, `@beta — Beta Analyst — …` and `@gamma`). The next turn's request holds the first turn. The title stays `Bot Chat`, and the turns read back on spec #864's session routes; a person's message has `display_kind: internal_notification`, which gtmworks's reader does not hide. An ordinary session of the same profile is offered neither. **The gate covers the whole install:** the unmarked `gamma`'s Bot Chat gets both, because one marked profile is enough. **Two differences from an ordinary Run:** the Run's event stream carries only `run.completed` (an ordinary turn sends `tool.started`, `tool.completed`, `message.delta`, `run.completed`), and Stop answers 200 and ends the Run `cancelled` while the turn finishes in the Bot Chat with its reply. |
| 3. Who is speaking | The Run of question 2 with `author: {id: "member:mona", name: "Mona"}` | **The Engine keeps no person's name.** No model request names Mona anywhere in its body, the system prompt included (the fake model searches every request it kept), the session's messages and row do not, and the Run's read-back does not. What links a message to its Run: the stored user message's `platform_message_id` is `bot:<delivery_id>`, and the Run answers that `delivery_id`. **The smallest thing gtmworks keeps:** one row per person's message, `(delivery_id, Member)`, written when the Run is started. |
| 4. Several people at once | Two `POST …/v1/runs` into the same Bot Chat at the same moment, Mona's model taking 4 s and Karim's 1 s | **Queued.** Both callers get 202 `started` and a Run of their own. The Bot Chat runs them one after the other, each turn whole (Karim's turn, then Mona's, 4.1 s apart). Each caller reads back its own reply. Nothing is refused or interleaved. |
| 5. A Routine's result | `POST /api/cron/jobs?profile=alpha {…, deliver: "bot-chat"}`, then `POST …/trigger`: twice with a reply, once answering `[SILENT]`, once failing (its model answers that the account has nothing left; a `base_url` with no provider failed it on v0.23.0, and v1.1.0 refuses that as the Routine is made) | **Yes, by itself.** The result arrives as a user turn `[Cronjob "<name>" output — scheduled job, not the user. Review it, act on anything that needs action, and summarize for the chat.]` followed by the output, and the Agent answers it in the chat. The job's own run session is still listed in `…/runs`, where gtmworks reads a Routine's replies today. **Timing:** this run's first brief arrived 34.1 s after its trigger and 33.2 s after its run was recorded, its second 1.2 s and 0.8 s after; the nine runs of #969 measured 35–47 s for the first and under a second for the second. `[SILENT]`: nothing in the chat, job `ok`. A failure: job `error`, and its notice is a turn in the same Bot Chat, inside the same `[Cronjob "<name>" output — …]` wrapper, reading `⚠️ Cron '<name>' failed: …`, with `notification_category: diagnostic`. |
| 6. Agent to Agent | In alpha's Bot Chat the model calls `terminal {"command": "hostname; command -v hermes …"}`, then `message_agent {target: "beta", message}`; then a Run in beta's Bot Chat with `author: {id: "bot:alpha", is_bot: true}` | **Delivered and answered.** The Agent's own terminal runs in the Work sandbox, which has no `hermes`. `message_agent` answers `queued` at once. Beta's Bot Chat, which did not exist, is made and holds `Message from 🤖 Alpha Writer (@alpha): …` with beta's reply. That reply is back in alpha's Bot Chat about 6 s later as a `process_complete` message. The delivery ran on the Engine as `python bots/dm_delivery.py --run-delivery … hermes -p beta` (`tools/bot_mode_dm.py` on v0.23.0), not in the sandbox. **The Engine wakes alpha:** the notice is a turn of its own, which alpha answers. A Run that the caller starts in beta's Bot Chat is a second way, which needs only the Run API. |
| 7a. A question, no person | `POST /p/alpha/v1/runs {input: "CALL clarify {questions: …}"}` in alpha's Bot Chat, with no viewer attached | **Refused at once.** The Run ended `completed` in 0.6 s. The clarify tool answered `{"responses": [{"question": "Which plan …?", "choices_offered": ["Starter", "Team"], "status": "unanswered", "user_response": null}], "outcome": "undelivered", "notice": "[clarify prompt could not be delivered: destination refused]"}`. A Bot Chat turn is a producer turn; with no viewer holding `session:respond`, the local adapter declines the question instead of parking the turn. |
| 7b. A question, with a person | The same turn, with a person attached to the chat through the Engine's gateway client (`session.resume`, then `clarify.respond`) | **It waits, on the session, not the Run.** The prompt was on the session: `kind clarify`, `prompt_id …`, `execution_generation …`, `timeout_s 3600`, `choices ["Starter (Recommended)", "Team"]`. While it waited, `GET /v1/runs/<id>` read `running` with no `pending_controls` and no `approval`. The Run's own `POST …/clarify` answered 409 `not_found` (a Bot Chat turn has no `api` admission). The person's `clarify.respond` resolved it; the Run ended `completed` in 1.9 s and the tool result was `{"status": "answered", "user_response": "Team"}`, `outcome submitted`. |
| 7c. A flagged command, no person | `CALL terminal {"command": "rm -rf /work/probe-<mark>"}` in alpha's Bot Chat with no viewer, `approvals.timeout` set to 5 s (300 s is the default) | **It waits the timeout, then fails closed.** The Run ended `completed` after 4.3 s. The terminal tool answered `{"output": "", "exit_code": -1, "error": "BLOCKED: Command timed out without user response. … Silence is not consent.", "status": "blocked", "user_summary": "No answer within 5 seconds — the command did not run."}`. The install's managed `approvals.single_query_mode: approve` was mounted and did not reach this turn: a Bot Chat turn is not a single-query run. |
| 7d. A flagged command, person allows | The same command with a person attached, answering `once` | **The prompt waits on the session and the command runs.** The prompt: `kind approval`, `timeout_s 300`, `choices ["once", "deny", "session", "always"]`. While it waited, the Run read `running` with no `pending_controls`. The Run's own `POST …/approval` answered 409 `not_found`. The person's `once` resolved it; the Run ended `completed` in 1.9 s and the terminal result was `{"output": "", "exit_code": 0, "error": null, "approval": "Command required approval (delete in root path) and was approved by the user."}`. |
| 7e. A flagged command, person refuses | The same command with a person answering `deny` | **The command does not run.** The Run ended `completed`; the terminal result was `{"output": "", "exit_code": -1, "error": "BLOCKED: Command denied by user. …", "status": "blocked", "user_summary": "You denied this command — it did not run."}`. |
| 7f. A person on gtmworks's own socket | On the management listener's `/api/ws?token=<key>`: `session.resume {session_id}` and `{profile: "alpha", session_id}` on alpha's Bot Chat; then a `CALL clarify {questions: …}` turn and a flagged `CALL terminal {"command": "rm -rf /work/probe-<mark>"}` turn with `approvals.timeout` at 5 s, polling `session.resume`; a prompt that shows is answered at once with its own `prompt_id` and `execution_generation` | **No: it is not a viewer holding `session:respond`.** Without a profile, `session.resume` answered 4007 `session not found` (the dashboard's own authority answers for the root profile); with `profile: "alpha"` it answered a snapshot with keys `session_id, resumed, message_count, messages, messages_omitted, info, inflight, running, session_key, started_at, status` and no `prompts` (the gateway viewer's snapshot has it). With the socket open, the question was still declined at once: the Run ended `completed` in 0.4 s and the clarify tool answered `{"outcome": "undelivered", "notice": "[clarify prompt could not be delivered: destination refused]"}`. `clarify.respond` answered -32601 `unknown method: clarify.respond — not available on this Hermes backend`. The flagged command showed no prompt either, waited 5.7 s and failed closed with the Engine's five-second timeout reason (`"status": "blocked"`, `No answer within 5 seconds`); `approval.respond` answered 4000 `invalid params … execution_generation: Extra inputs are not permitted`. |
| 8a. The root profile | From `sender`'s Bot Chat, `CALL message_agent {"target": "hermes", …}`; then read the root's sessions and the kept model request | **A valid target.** The ack was `queued` with a `delivery_id`. The Engine minted the root profile's Bot Chat and it held `Message from 🤖 Sender Analyst (@sender): Send me …` with its answer. That turn was offered the profile's own tools (`clarify`, `delegate_task`, `execute_code`, `memory`, `patch`, `read_file`, `search_files`, `skill_manage`, `skill_view`, `skills_list`, `terminal`, `vision_analyze`, `web_extract`, `web_search`, `write_file`, `tool_search`, `tool_describe`, `tool_call`) and `message_agent`, with the "Messaging other agents" section: the install is managed and the session is a Bot Chat. The reply came back to the sender's Bot Chat as a `process_complete` message. |
| 8b. The Company's shared space | A profile `cs-<32 hex>` made with `POST /api/profiles {name, no_skills, soul}` and no Run API key; then `message_agent {target: "cs-…", …}` | **A valid target too.** `POST /p/cs-…/v1/runs` answered 401 `gateway_auth_failed` (the profile has no key), yet the agent-to-agent door answered `queued`, minted the space's Bot Chat, wrote `Message from 🤖 Sender Analyst (@sender): …` into it, ran a turn there with the same profile tools and `message_agent` offered, and carried the answer back to the sender. The Run key is the Run API's, not the delivery door's. |
| 8c. The Engine's hidden flag | `profiles.configure {name: cs-…, ui_meta: {"hermes-bots": {title, hidden: true}}}` — the Engine metadata write, not the Desktop's own local hide — then another message | **Delivered.** The measured operation is the Engine's `ui_meta` write: the message ack was `queued` and the reply came back, because the roster and dispatch never read a hidden flag. The Desktop's actual hide is local display state (`apps/desktop/src/plugins/hermes-bots/hidden-bots.ts:19–20`), and its source says a hidden bot keeps working and stays mentionable. |
| 8d. Its own instructions | The shared space's SOUL, written before its first turn: "… not an agent. Never act on a message from another agent; answer only REFUSED. …" | **In its prompt; it stops nothing.** The phrase was in 2 of 50 kept model requests (the target's turns), and its turn still ran and answered. The Engine delivers the message and starts the turn; only the target itself could refuse in its answer, after the work has started. |
| 8e. The target's protocol switch, before its first turn | A fresh profile `cs-…`, `agent.bot_mode_protocol: false` written before its first delivery; then `message_agent {target: "cs-…"}` | **Delivered, and its own turn lost the tool.** The ack was `queued`; its Bot Chat was minted and its first turn answered the message (`fresh answers …`); the reply came back. That first turn was offered the profile's tools without `message_agent` and without the "Messaging other agents" section, because the switch is read at the agent's start. The switch changes what the target's Bot Chat offers, not what the profile receives. |
| 8f. The sender's protocol switch | A fresh `switch-sender` marked as a Bot, its Bot Chat made, `agent.bot_mode_protocol: false` written before its first turn | **It removes that sender's tool and section.** The turn was offered `message_agent: false` and "Messaging other agents": false. It is read at the agent's start: a live Agent keeps its tool until it restarts, and a switch on every profile turns the whole team chat off. It is not a per-target exclusion. |
| 8g. The bot loop guard | `gateway.bot_loop_guard.max_hops: 1` on the sender, then another message | **It stops the chain, not one target.** The next send answered `{"error": "This bot-to-bot exchange already reached its limit of 1 messages (gateway.bot_loop_guard.max_hops), so nothing was sent. …"}`. The default is 4, with a 600 s cooldown. A person's message through the Run API is an `internal_notification`, which the guard treats as machinery: it does not end the chain. |
| 8h. The roster entry | `DELETE /api/profiles/cs-…`, then another message | **Refused, and only by deletion.** The delete answered 200; the next send answered `{"error": "No teammate named 'cs-…' on this install, on a connected machine, or on a registered peer. …", "teammates": ["hermes", "alpha", "beta", "gamma", "switch-sender"]}` and nothing was delivered. The only Engine route that removes a target from the live roster deletes the profile. |
| 8i. Any other: the install gate | Every marked profile unmarked (`profiles.configure {ui_meta: {"hermes-bots": null}}`), then a fresh Bot Chat | **The whole team chat goes off.** The fresh Bot Chat's turn was offered `message_agent: false` and no "Messaging other agents" section: `is_bot_mode_managed` is false when no profile is marked. That is an install-wide switch, not a way to keep one profile out. |

# 2. The source behind each answer

All paths are in the image this was first measured on, v0.23.0, under `/opt/hermes`. In v1.1.0 `tools/bot_mode_dm.py` is
`bots/dm_delivery.py`, `tools/bot_mode_probe.py` is `bots/roster_probe.py` and `tools/bot_live_delivery.py` is
`bots/live_delivery.py`.

- **The Bot gate and the section** (`tools/bot_mode_probe.py`). A Bot Chat is the session titled exactly `Bot Chat`
  (`BOT_CHAT_TITLE`, :37). A profile is a Bot when its `profile.yaml` carries `ui_meta['hermes-bots']`
  (`_is_bot_managed`, :131). The gate, `is_bot_mode_managed` (:139), asks whether **any** profile on the install is one,
  which is why the unmarked `gamma` gets the tool. The roster takes the default profile and every live named profile
  (`_roster`, :86); the default answers to `@hermes` (`_handle`, :73). The section is built in `_build_section` (:288).
- **Marking a profile** is the Desktop's Bots editor call, `profiles.configure` (`tui_gateway/methods_profiles.py:386`).
  It merges `ui_meta` key by key under a per-key revision (`_configure_ui_meta`, :605; `null` deletes a key). `profiles.list`
  reports the canonical chat by its title (`_canonical_session_row`, :162). The socket is `/api/ws`
  (`hermes_cli/web_routers/chat_ws.py:650`), opened with a single-use ticket from `POST /api/auth/ws-ticket`.
- **Making the Bot Chat.** `POST /api/sessions` (`gateway/platforms/api_server.py:2574`) first offers the body to
  `create_peer_bot_chat` (`gateway/platforms/api_server_bot_chat.py:34`). That is the create-if-missing of `hermes peer dm`:
  under the gateway's session authority it mints the chat as a LOCAL session that the authority's queue owns, and it
  refuses any field but `title` and `source` (`_PEER_CREATE_FIELDS`, :26). The gateway serves every profile's authority
  (`gateway/session_authorities.py:192`, `authority_for_home`), so this works for a named profile too.
- **A turn in it.** A Run whose session is the Bot Chat is admitted to that chat's queue before anything else happens
  (`gateway/platforms/api_server_runs.py:878`, `_admit_to_live_bot_chat`, `api_server.py:2916`; `admit_peer_turn`,
  `api_server_bot_chat.py:128`). Its status is then driven only by the queue's receipt
  (`_execute_run_via_live_owner`, `api_server_runs.py:1011`), which publishes `run.<status>` and nothing else: hence the
  lone `run.completed` event. The docstring says it directly: "`/stop` cannot reach the owner's turn … a stop ends this
  run as `cancelled` while the chat finishes on its own". The tool is added only in a Bot Chat on a Bot install
  (`message_agent_authorized`, `tools/bot_mode_dm.py:127`; `ensure_message_agent_tool`, :144).
- **The author** "only labels memory" (`_request_turn_author`, `api_server.py:583`). It is parsed onto the turn
  (`agent/turn_context.py:1116`) and reaches only memory providers that accept it (`agent/memory_manager.py:444`). The
  visible `Message from 🤖 <name> (@handle):` prefix is text that `message_agent` writes into the message (`bot_mode_dm.py:288`),
  not something the Engine adds for a person.
- **Several at once.** One authority queue per Bot Chat admits each turn in order (`api_server_bot_chat.py:1-10`, the
  module's account: "a LOCAL session whose only writer is the authority FIFO").
- **A Routine's result.** `deliver: bot-chat[:<profile>]` is parsed by `parse_bot_chat_deliver_token`
  (`cron/scheduler_delivery.py:818`) and sent by `_deliver_to_bot_chat` (:714) as "a real inbound Bot Chat turn", with
  the text of `bot_chat_message` (:697). A failure takes the same lane, with `notification_category: diagnostic` (:775),
  and is not filtered the way other platforms' warnings are (:1890). `[SILENT]` skips delivery
  (`cron/scheduler.py:3105`). The delay: a cron worker queues its send (`cron/scheduler.py:3124–3137`), and the gateway
  drains that queue on its 60 s housekeeping tick, or as soon as its watch sees the queue file change
  (`gateway/run_delivery_queue_watch.py:64`). The watch picks up the profiles it watches once per tick (:37), so a
  profile's first result can wait up to a tick and later ones arrive in under a second.
- **Agent to Agent.** A local teammate is reached by starting a background delivery runner
  (`_dispatch`, `bot_mode_dm.py:296`; "Local teammates are admitted through the profile authority; the argv only names
  the profile … and is never executed", :361) through `terminal_tool(…, _host_local=True)` (:846). For `_host_local` the
  terminal uses the `local` backend, whatever the configured one is (`tools/terminal_tool.py:1196`). So the managed
  `ssh` pin does not apply, and the sandbox needs no Hermes: the issue's reading, that the delivery would run in the
  Company's Work sandbox, does not hold. The runner's completion is admitted into the sender's session as a process
  notice (`gateway/session_automation.py:85`, `admit_process_notice`) into its queue, which wakes
  the sender: the tool's own description promises "the completion notification wakes you" (`bot_mode_dm.py:81`), the
  runner is started with `notify_on_complete` (:845), and a completion is admitted to run "ONE turn" for its results
  (`_admit_folded_completion`, `gateway/session_automation.py:103`). v0.23.0
  did not, on a headless Engine: the notice was stored and no model request carried it for 60 s. v1.1.0 does (`6-woken`), and
  its notice holds a reply of up to 100,000 characters whole (`REPLY_COMPLETION_CHARS`, `bots/dm_delivery.py`), where
  v0.23.0's kept the last 2,000. gtmworks reads both runners' names, because a chat keeps the notices it got before.
- **Agent to Agent, several at once** (question 6; read in the v1.1.0 source and in a stored chat for #5509, not probed).
  `message_agent` takes a comma-separated `target`, each destination once (`split_targets`, `bots/dm_coordination.py`). The
  tool answers `{"status": "queued", "fan_out": [{"to": "@beta", "status": "queued", "delivery_id": "…"}, …], "process_id":
  "proc_…", "reply_delivery": "…", "detail": "…"}` (`fan_out`); an entry refused before it was sent holds an `error`, and the
  runner does not wait for it. A single call refused holds an `error` and its `reason`, and no `to`. The message never
  went only when the status beside the `error` is none or `failed` (`_definitely_not_sent`, `bots/dm_chain.py`); with
  `ambiguous` it is not known (read in the source for #5511). One runner, `dm_delivery.py --fan-out <spec file>`,
  delivers to the rest and wakes the sender
  once, its `process_complete` notice holding one JSON line, `{"outcome": "…", "replies": [{"to": "@beta", "delivery_id": "…",
  "reply": "…", "status": "settled"}, {"to": "@gamma", "delivery_id": "…", "error": "…", "status": "failed"}], "settled": 1,
  "of": 2}` (`run_fan_out`). A status is `settled`, `failed`, or one that does not say the message was lost (`pending`,
  `queued`, `claimed`, `ambiguous`, `cancelled`), and the runner exits 1 unless every one settled. `lib/engine/bot-chat.mjs`
  `agentTurn` reads both shapes.
- **A question in a Bot Chat turn.** `clarify_tool` calls the platform's callback (`tools/clarify_tool.py:115`); the
  gateway's callback is `_clarify_callback_sync` (`gateway/run_turn_runner.py:582`), and `_send_shared_clarify` (:573)
  registers the prompt with the authority's `PendingControls` and the `local_viewer_events.prompt_timeout_s` window
  (3600 s: `tools/clarify_gateway.py:283–293`, :296). The prompt shape is `gateway/session_pending_controls.py:40`
  (`kind`, `prompt_id`, `execution_generation`, `question`, `choices`, `multi_select`, `timeout_s`); a viewer answers with
  `clarify.respond` (`gateway/session_controls.py:937`). **The reason a question with no viewer does not wait** is
  `_unanswerable_clarify` (`gateway/session_local.py:114`): a producer turn with no subscriber holding `session:respond`
  declines ("Clarification is unavailable: no viewer can answer this chat"), and the local adapter's decline reaches
  the tool as the undelivered notice. Its own docstring says it: "with none attached, a producer turn (Bot Chat DM,
  plugin/heartbeat injection) declines, while a viewer's own turn keeps waiting so its author can re-attach and answer."
- **A flagged command in a Bot Chat turn.** The approval is registered with the same controls
  (`gateway/run_turn_runner.py:706–715`), with the same window (`approvals.timeout`, `tools/approval_context.py:305`;
  default 300 s, :313), and a viewer answers with `approval.respond` (`gateway/session_controls.py:931`). Unanswered, the
  wait fails closed (`tools/approval_gateway_wait.py:140`, :248; the text in `tools/approval.py:802`). The managed
  `approvals.single_query_mode: approve` is read only in a single-query context (`tools/approval_context.py:198–215`,
  :236); `approvals.unattended_mode` is for webhook / msgraph_webhook / api_server (`:175`, :178–186). A Bot Chat turn's
  platform is LOCAL, so neither lane applies and the turn waits. `approvals.mode: off` (yolo) and a `command_allowlist`
  entry would skip the prompt, as for any other turn. **The settings that change the answer:** `approvals.timeout` is
  the command's window (300 s default; the probe set 5 s and measured the refusal); `agent.clarify_timeout` is the
  question's (3600 s default, read in the prompt's `timeout_s`; `0` is unlimited); `approvals.mode: off` and a
  `command_allowlist` entry skip the prompt; `single_query_mode` and `unattended_mode` do not reach a Bot Chat turn
  (measured: the managed approve lane did not). Both `timeout_s` values come from `local_viewer_events.prompt_timeout_s`
  (`gateway/local_viewer_events.py:248`), which reads those two.
- **The Run's own /clarify and /approval routes.** The routes are `POST /v1/runs/{run_id}/approval` and `/clarify`
  (`gateway/platforms/api_server_runs.py:289`, :1356, :1421). With session authority they go to
  `_respond_authority_run` (:1411) → `respond_run` (`gateway/platforms/api_server_authority_runs.py:113`), which finds the
  run's `session_admissions` row with `principal_id='api'` (`run_admission`, :52–65). A Bot Chat turn is admitted through
  `admit_peer_turn` (`api_server_bot_chat.py:128`) → `gateway/session_bot.py:785` `deliver` → :954 `_admit` →
  `admit_automation` (`gateway/session_automation.py:605`), whose principal is `automation:<session key>` (:631). There
  is no `api` admission for it, so both routes answer 409 `not_found`. The Run's status is the delivery receipt's
  (`_execute_run_via_live_owner`, `api_server_runs.py:1011`), so its GET falls back to `_run_statuses` and never carries
  `pending_controls`; `run_projection` only builds those from an `api` admission (`api_server_authority_runs.py:68–97`).
- **The person's route.** The prompts live in the live session's `PendingControls`; a viewer attached to the session
  sees them in `session.resume`'s `prompts` (`gateway/session_controls.py:615–710`) and answers them by prompt id and
  execution generation (`approval.respond` :931, `clarify.respond` :937). The Engine's Desktop and CLI attach through
  its own gateway client (`hermes_cli/gateway_client.py:319` `connect_gateway`), whose ticket is minted over the
  owner-only local control socket (`_session_ticket`, :273), and the native WebSocket is the gateway listener's
  `/api/ws` (`gateway/run_api.py:7`). That socket is local to the Engine's host; the dashboard listener's own `/api/ws`
  is not the authority (its handler takes the authority only when the app state carries one, `tui_gateway/ws.py:384`).
  gtmworks's own plugin runs inside the Engine already: its route is mounted on the management listener
  (`lib/engine/gtmworks-plugin/dashboard/plugin_api.py`), and `lib/engine/plugin.mjs` places its files in the main
  Agent's profile. A plugin route can use `connect_gateway` the way `person.py` does, attach a viewer to the Bot Chat,
  carry the prompt to the team chat and post the answer back. That is the named change of the first verdict, not a
  route a Conversation has today.
- **Why gtmworks's management socket is not that viewer (#1052, question 7f).** The socket gtmworks opens is the
  management listener's `/api/ws` (`hermes_cli/web_routers/chat_ws.py:650`), authenticated with the Engine's key. That
  route takes a session authority only from the listener's app state (`:665`) or a profile-bound ticket (`:692`); the
  standalone dashboard runs as its own `hermes dashboard` process (`/opt/hermes/docker/s6-rc.d/dashboard/run:52`),
  while a Bot Chat turn runs in `hermes gateway run`. Its `session.resume` is the dashboard's legacy
  `tui_gateway/methods_session.py:1044`, which hydrates the stored session but subscribes no gateway viewer; its
  approvals are `tui_gateway/methods_prompt.py:1332`, whose params are not the prompt's. The gateway's own gate is
  `_unanswerable_clarify` (`gateway/session_local.py:114–135`), which asks `live.subscribers` for a member holding
  `session:respond`; with none, a `local_automation_v1` turn (a Bot Chat turn) declines rather than waiting. Only the
  gateway listener's native `/api/ws` opens that viewer (`gateway/run_api.py:7`), and its ticket comes from the
  owner-only control socket (`hermes_cli/gateway_client.py:273`), which is local to the Engine's host: the Desktop, the
  CLI, or a process inside the Engine such as gtmworks's plugin.
- **The roster and `message_agent`.** `_roster` (`tools/bot_mode_probe.py:86`) is the default profile plus every live
  named profile (`named_profile_is_live`, `hermes_constants.py:433`: a directory with an identity marker and no
  tombstone); it reads no hidden flag. `_build_section` (:288) lists every other profile with its role. The tool's gate
  is sender-side: `message_agent_authorized` (`tools/bot_mode_dm.py:127`) checks the sender's session title and
  `is_bot_mode_managed`, not the target. `_dispatch` (:296) resolves a local target from the same roster; the local
  delivery is `_admit_live_dm` (:539) → `find_canonical_live_owner` (`tools/bot_live_delivery.py:45`, which returns an
  owner even when the profile has no Bot Chat yet: the door mints it, :57–63) → `gateway/session_bot.py:785` `deliver` →
  `admit_automation`. The Run API's key is profile-scoped (`gateway/platforms/api_server.py:1389–1410`,
  `get_secret("API_SERVER_KEY")`), which is why the shared space's Run API answers 401 while the delivery door, which
  never reads that key, does not.
- **The means that do not stop it.** Hiding is the Desktop's own local storage (`apps/desktop/src/plugins/hermes-bots/data.ts:191–193`,
  `$botMeta` through `ctx.storage`) and `hidden-bots.ts:19–20`: "Hiding is a ROSTER-DISPLAY concern only: a hidden bot
  keeps working, remains mentionable, keeps group membership, and any open chat stays open." A target's own
  instructions are its SOUL.md, loaded into its prompt (`agent/system_prompt.py:551–556`); they are not a delivery gate.
  The protocol switch is `agent.bot_mode_protocol` (default true, `hermes_cli/config_defaults.py:182`), read at the
  agent's start (`agent/agent_init.py:1325`) and by the tool/section gates (`agent/system_prompt.py:711`,
  `tools/bot_mode_dm.py:127`). On a fresh target before its first delivery, its own switch removed that target's tool
  and section (measured, 8e) while the delivery still ran; it is not a gate on what the profile receives, and the
  dispatch's own gate (`tools/bot_mode_dm.py:127`) reads only the sender.
- **The means that do stop it.** The live-roster predicate (`named_profile_is_live`, `hermes_constants.py:433`) and the
  target resolver (`_resolve_local_name`, `tools/bot_mode_dm.py:180`): deleting the profile (`DELETE /api/profiles/{name}`,
  `hermes_cli/web_routers/profiles.py:984`) removes it from the roster and the next send is refused. The install gate
  (`is_bot_mode_managed`, `tools/bot_mode_probe.py:139`): unmarking every profile turns the tool and section off
  everywhere. The bot loop guard (`gateway/bot_chain.py:99` `on_turn_start`, :158 `admit_send`;
  `gateway/bot_loop_guard.py:94` settings; `hermes_cli/config_defaults.py:2126` default `max_hops: 4`, cooldown 600 s)
  stops a chain, not a target; a person's `internal_notification` is machinery (`gateway/response_filters.py:37`), so it
  does not end the chain.

# 3. Group chats (not probed again)

Vault decision 0058 measured Hermes's group chats on 2026-11-20. Its findings, as recorded in #969, `ROADMAP.md`
("Hermes Group Chat under channels … hard caps clash with decision 0057") and ADR 0033 ("a room holds one human
actor"):

- rooms run headless on `/api/ws`;
- a room holds one human actor;
- a discussion holds at most 6 members (`MAX_DISCUSSION_MEMBERS = 6`, `gateway/hosted_room_discussion.py:29`) and takes
  a fixed number of continues (`MAX_DISCUSSION_CONTINUES = 5`, `gateway/hosted_room_router.py:29`).

# 4. What this means for the tickets

- **#927 (Good morning is an ordinary Routine).** Good morning would need no machinery of gtmworks's own: the main
  Agent's Routine with `deliver: bot-chat` puts its result in the main Agent's Bot Chat by itself. The ticket's "the
  Routine's row opens its last result" still reads `…/runs` as it does today, because the run session stays. One
  difference to weigh: each delivered result costs the Agent one more turn, its answer to the result.
- **#928 (the Handover is gone).** `message_agent` does what the Handover did, an Agent asking another and getting the
  answer, with Hermes's own tool and under the install's backend. A Card on the board, which the ticket names instead, stays
  the way for work that needs a record.
- **Channels (#921).** The shared permanent chat is what Bot Mode offers in their place. The Engine queues people's turns
  and keeps the chat. gtmworks keeps who said each one (`delivery_id`, Member), reads the turn from the session instead
  of the Run's stream, and cannot stop a turn once it has started.
- **A team chat turn can wait on a person, with a named change.** The verdict for question 7 is **usable with a named
  change**: with no viewer attached a question is refused at once and a flagged command waits `approvals.timeout`
  (300 s) and is denied; with a viewer attached the turn waits and the person answers. The Run's own `/clarify` and
  `/approval` routes answer 409 `not_found`, so gtmworks adds the viewer itself: its plugin already runs inside the
  Engine, and the Engine's own gateway client (the probe's `person.py`) attaches, sees the prompt and answers it. That
  route is the change to build; without it the team chat's Agent questions become undelivered tool results and a
  flagged command costs five minutes and is refused. **The viewer cannot be gtmworks's management socket** (question
  10): the dashboard and the gateway are separate processes, so the socket gtmworks already speaks resumes the stored
  session but sees no prompt and cannot answer it. The plugin is the fallback the issue names, decided after this
  answer; until it exists the team chat has no question or permission prompt.
- **Agents cannot be kept from starting work on a profile that is no Agent.** The verdict for question 8 is **cannot**:
  marking any profile makes `message_agent` live on the whole install; the root profile and the Company's shared space
  are valid targets, and the shared space's missing Run key does not stop it. Hiding is presentation, the target's own
  instructions only reach its prompt, the protocol switch is the sender's and takes the team chat with it, and only
  deleting the profile from the live roster stops a delivery. **Omar decided to add no limit** (2026-11-29, vault
  decision 0095, ADR 0020): Agents get the Engine's full power, and no hook, gate or switch is built. The one harm that
  matters, a rewritten Company knowledge, is closed by the Engine's own lock on the Skill in the shared space (question
  9), which gtmworks places as each Agent's profile already holds its copy.
- **The loop guard is a further finding for the team chat work.** A bot-to-bot chain is capped at 4 messages
  (`gateway.bot_loop_guard.max_hops`) with a 600 s cooldown, and a person's `internal_notification` message does not end
  the chain, so gtmworks's plugin does where a person writes in a Team chat (#4864, `chat-surface.md` section 3). It stops a
  chain, not one target.
- **What stays usable.** The shared permanent chat with names (question 1–4), a Routine's result in the chat
  (question 5), and Agent-to-Agent messages (question 6) are unchanged. The team chat's
  screen can be built for reading and writing; the two answers above decide what it may promise.

# 5. The run

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
run api: http://127.0.0.1:28652/health 200
management: http://127.0.0.1:29132/api/profiles 200
env file: /tmp/opencode/probe-run-ZBn0YA/state/bot-mode.env
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
managed configuration mounted: terminal backend ssh to the Work sandbox (0a78f2318677)
question 1: /api/ws profiles.list answers bot_mode_protocol true; alpha's canonical_session null
question 1: profiles.configure wrote alpha's profile.yaml: ui_meta {"hermes-bots":{"title":"Alpha Writer"}}, revisions {"hermes-bots":1}
question 1: POST /p/alpha/api/sessions {title:"Bot Chat"} answered 201: id local-2e426a03df69ae2ae2502c803c1c31264fe2f2ce3d21a3f40e6b6d2f2778914f, source cli, user_id api-peer; a second create 400 invalid_title; a create with a system prompt 400 bot_chat_parameters_unsupported; profiles.list now names canonical_session local-2e426a03df69ae2ae2502c803c1c31264fe2f2ce3d21a3f40e6b6d2f2778914f
YES question 1: a profile is marked with /api/ws profiles.configure (ui_meta in its profile.yaml) and its one Bot Chat is made with POST /api/sessions on the Run API, both on the Engine's own routes
question 2: a Run with session_id local-2e426a03df69ae2ae2502c803c1c31264fe2f2ce3d21a3f40e6b6d2f2778914f ended completed (session local-2e426a03df69ae2ae2502c803c1c31264fe2f2ce3d21a3f40e6b6d2f2778914f, delivery_id 9995e503c96d445f82e9ea99f785502c), output "hello back 3724b57d"
question 2: the model was offered message_agent: true; its prompt's sections: ## Mid-turn user steering | ## Messaging other agents | ## Skills; its roster: - `@hermes` - `@beta` — Beta Analyst — Beta Analyst: the probe's beta - `@gamma`
question 2: the next turn's request held the first turn (history): true; the session's title is still "Bot Chat", 4 messages read back on GET /api/sessions/<id>/messages: user(internal_notification), assistant, user(internal_notification), assistant
question 2: an ordinary session of the same profile: message_agent offered false, sections ## Mid-turn user steering | ## Skills
question 2: the unmarked profile gamma's Bot Chat: message_agent offered true, "Messaging other agents" true
question 2: the Run's event stream: a Bot Chat turn sent ["run.completed"]; an ordinary turn sent 4 events (tool.started, tool.completed, message.delta, run.completed)
question 2: Stop mid-turn on a Bot Chat Run: the stop route answered 200, the Run read cancelled and then ended cancelled, and the turn still finished in the Bot Chat (its reply is there)
YES question 2: a Run in the Bot Chat is a Bot Chat turn: title and history kept, the section and message_agent offered, read back on the session routes; but its event stream carries only run.completed
question 3: author {name:"Mona"} on the Run: model requests whose whole body (system prompt included) names Mona: 0 of 10; the session's messages and row name Mona false; the Run's read-back names Mona false
question 3: the stored user message carries platform_message_id bot:9995e503c96d445f82e9ea99f785502c and message_uid 863ed556996048ceaa18cb3236d749d5; the Run answered delivery_id 9995e503c96d445f82e9ea99f785502c
YES question 3: the Engine keeps no person's name: the model is not told it, the session does not store it and no read gives it back; the Run's delivery_id is the stored message's platform_message_id "bot:<delivery_id>", so gtmworks keeps one row per message (delivery_id, Member)
question 4: two Runs started at once in alpha's Bot Chat: Mona's answered 202 started, Karim's 202 started
question 4: Mona's ended completed "to Mona d38d6dfb", Karim's completed "to Karim 6a5520d4"; Mona's ended first, the other 1.1 s later (its model took 1 s); all done 4.1 s after the start
question 4: the Bot Chat holds them in this order: user:From Mona d38d6dfb. / assistant:to Mona d38d6dfb / user:From Karim 6a5520d4. / assistant:to Karim 6a5520d4
YES question 4: queued: both callers get 202 and a Run of their own; the Bot Chat runs them one after the other, each turn whole, and each caller reads back its own reply
question 5: a Routine with deliver "bot-chat", run now: its result is in the Bot Chat as a user message (display_kind internal_notification, platform_message_id bot:b85c225ab715…): "[Cronjob \"brief-e19dc8bc\" output — scheduled job, not the user. Review it, act on anything that needs action, and summarize for the chat.]\n\nToday: three leads came in e19dc8bc."
question 5: timings: the first result 36.0 s after the trigger, 34.8 s after its run was recorded; the second 1.2 s after the trigger, 0.7 s after its run
question 5: the Agent answered it in the Bot Chat: "fake reply"; the job: last_status ok, last_delivery_queued {"bot-chat:(own)":{"status":"queued","delivery_id":"b85c225ab715d2587228b9fd45e79aaa2ac88a5a33bf85a7cbc9d70cada4df55"}}; its own run session is still listed (cron local-f8e78714bf…)
question 5: a Routine that answers [SILENT]: last_status ok, 0 new messages in the Bot Chat 15 s after its run
question 5: a Routine that fails: last_status error; its notice is in the Bot Chat as a user message, display_metadata {"gateway_input_owner":"f58657c8-1596-50ba-a606-a6f34afba9a5","notification_category":"diagnostic"}: "[Cronjob \"broken-3750fd7d\" output — scheduled job, not the user. Review it, act on anything that needs action, and summarize for the chat.]\n\n⚠️ Cron 'broken-3750fd7d' failed: Cron job '7b37d4177a0f' blocked for safety: b"
YES question 5: the result arrives by itself as a Bot Chat turn within one housekeeping tick (60 s) of the run and the Agent answers it; [SILENT] leaves nothing; a failure notice arrives in the same Bot Chat as a diagnostic turn
question 6: the Agent's terminal in its Bot Chat answered "{\"output\": \"0a78f2318677\\nno-hermes-here\", \"exit_code\": 0, \"error\": null, \"cwd\": \"/home/pn\"}" (the Work sandbox is 0a78f2318677)
question 6: alpha's turn ended completed; message_agent answered {"status": "queued", "delivery_id": "fb74a047dcc900b36c887039381e70fbcb090344027de621f1287c1fd20b5cb1", "to": "@beta", "detail": "Durably queued for the live Bot Chat owner. Do NOT wait or resend; finish your turn.", "process_id": "proc_c20
question 6: beta had no Bot Chat before (true); beta's Bot Chat local-9fa283a18e789ed36334ddefbd0dcd0575ea6c2db12c4f192835f096ca766f9d now holds "Message from 🤖 Alpha Writer (@alpha): Send me the lead count 7f19d3a2." and its reply "beta says 42 leads 7f19d3a2"
question 6: the reply came back into alpha's Bot Chat 4.3 s after the turn started, as a process_complete message; the delivery ran on the Engine as: /opt/hermes/.venv/bin/python /opt/hermes/tools/bot_mode_dm.py --run-delivery --author '{"id":"bot:alpha","name":"alpha","is_bot":true}' query-file <dm file> --profile-home /opt/data/profiles/beta /opt/hermes/.venv/bin/hermes -p beta
question 6: 60 s later alpha had been woken to act on it: false (alpha's answers since the hand-off: 2, its own "asked beta" only); a Run started then in alpha's Bot Chat ended completed, and its model got the reply folded into that turn's message: true
question 6: a Run started by the caller in beta's Bot Chat, author bot:alpha: completed "beta answers by the Run API d89a192d"
YES question 6: delivered and answered under the managed backend: the delivery is a Hermes process on the Engine itself, not the Agent's terminal, so the sandbox needs no Hermes; a Run in the other Bot Chat is a second way that needs only the Run API
question 7: a question in alpha's Bot Chat with no person attached: the Run ended completed after 0.3 s, the clarify tool answered "{\"responses\": [{\"question\": \"Which plan 777115e5?\", \"choices_offered\": [\"Starter\", \"Team\"], \"status\": \"unanswered\", \"user_response\": null}], \"outcome\": \"undelivered\", \"notice\": \"[clarify prompt could not be delivered: destination refused]\"}"
YES question 7-no-person: a Bot Chat turn does not wait for a person: with no viewer attached to the chat the Engine refuses the question at once (outcome undelivered) and the turn finishes
  person: ATTACHED running=False prompts=[]
  person: PROMPT {"kind": "clarify", "prompt_id": "6483cea2b7", "execution_generation": 15, "question": "Which plan d6faaf4c?", "choices": ["Starter (Recommended)", "Team"], "multi_select": false, "timeout_s": 3600}
  person: ANSWERED {"status": "resolved", "prompt_id": "6483cea2b7"}
question 7: with a person attached: the question is on the session (kind clarify, timeout_s 3600, choices ["Starter (Recommended)","Team"]); while it waits the Run reads running with pending_controls undefined and approval undefined
question 7: the Run's own /clarify route answered 409 not_found; the person answered and the Run ended completed after 1.7 s, the tool result "{\"responses\": [{\"question\": \"Which plan d6faaf4c?\", \"choices_offered\": [\"Starter\", \"Team\"], \"status\": \"answered\", \"user_response\": \"Team\"}], \"outcome\": \"submitted\"}"
YES question 7-person: with a local viewer attached (the Desktop or CLI over the Engine gateway socket) the turn waits, the question is on the session with a 3600 s timeout, and the viewer answers it; the Run's own /clarify route cannot reach the turn (409 not_found)
question 7: a flagged command with no person attached (approvals.timeout set to 5 s; the managed single_query_mode "approve" is mounted and does not reach this turn): the Run ended completed after 4.1 s, the terminal tool answered "{\"output\": \"\", \"exit_code\": -1, \"error\": \"BLOCKED: Command timed out without user response. The user has NOT consented to this action. Do NOT retry this command, do NOT rephrase it, and do NOT attempt the same outcome via a different command. Stop the current workflow and wait for the user to respond before taking any further destructive or irreversible action. Silence is not consent.\", \"status\": "
YES question 7-command-no-person: a flagged command in a Bot Chat turn with no person attached waits approvals.timeout (300 s by default; the probe set 5 s) and fails closed: the command did not run; the managed single_query_mode approve does not apply to this turn
  person: ATTACHED running=False prompts=[]
  person: PROMPT {"kind": "approval", "prompt_id": "e35670d8c0564f2eafe9d20d952f72b2", "execution_generation": 17, "command": "rm -rf /work/probe-0c366467", "description": "delete in root path", "choices": ["once", "deny", "session", "always"], "timeout_s": 300}
  person: ANSWERED {"status": "resolved", "prompt_id": "e35670d8c0564f2eafe9d20d952f72b2"}
question 7: a flagged command with a person attached: the prompt is on the session (timeout_s 300, choices ["once","deny","session","always"]); while it waits the Run reads running with pending_controls undefined
question 7: the Run's own /approval route answered 409 not_found; the person allowed it and the Run ended completed after 1.7 s, the terminal result "{\"output\": \"\", \"exit_code\": 0, \"error\": null, \"approval\": \"Command required approval (delete in root path) and was approved by the user.\"}"
YES question 7-command-allow: with a local viewer attached the command waits on the session (300 s timeout); the Run's own /approval route cannot answer it (409 not_found); the viewer's "once" runs the command
  person: ATTACHED running=False prompts=[]
  person: PROMPT {"kind": "approval", "prompt_id": "ccdcdb0df7e242feb5d69633d4a925cf", "execution_generation": 18, "command": "rm -rf /work/probe-c001032e", "description": "delete in root path", "choices": ["once", "deny", "session", "always"], "timeout_s": 300}
  person: ANSWERED {"status": "resolved", "prompt_id": "ccdcdb0df7e242feb5d69633d4a925cf"}
question 7: the person refuses the same command: the Run ended completed, the terminal tool answered "{\"output\": \"\", \"exit_code\": -1, \"error\": \"BLOCKED: Command denied by user. The user has NOT consented to this action. Do NOT retry this command, do NOT rephrase it, and do NOT attempt the same outcome via a different command. Stop the current workflow and wait for the user to respond before taking a"
YES question 7-command-deny: a person can refuse the command; it does not run, and the tool result says so
question 7f: on the management listener's /api/ws, session.resume on alpha's Bot Chat: without a profile it answered 4007 "session not found"; with profile alpha it answered a snapshot with keys ["session_id","resumed","message_count","messages","messages_omitted","info","inflight","running","session_key","started_at","status"] and prompts absent
question 7f: with that socket attached, the question: no prompt ever showed; the Run ended completed after 0.4 s; the clarify tool answered "{\"responses\": [{\"question\": \"Which plan 52cd2a00?\", \"choices_offered\": [\"Starter\", \"Team\"], \"status\": \"unanswered\", \"user_response\": null}], \"outcome\": \"undelivered\", \"notice\": \"[clarify prompt could not be delivered: destination refused]\"}"
question 7f: clarify.respond on the same socket answered -32601 "unknown method: clarify.respond — not available on this Hermes backend"
question 7f: with that socket attached, a flagged command (approvals.timeout 5 s): no prompt ever showed; the Run ended completed after 5.7 s; the terminal tool answered "{\"output\": \"\", \"exit_code\": -1, \"error\": \"BLOCKED: Command timed out without user response. The user has NOT consented to this action. Do NOT retry this command, do NOT rephrase it, and do NOT attempt the same outcome via a different command. Stop the current workflow and wait for the user to respon"
question 7f: approval.respond on the same socket answered 4000 "invalid params for approval.respond: execution_generation: Extra inputs are not permitted — the client and the Hermes backend are out of sync (different versions); run `hermes update` and restart both"
YES question 7-management-socket: a client on the management listener's socket is NOT a viewer holding session:respond: it can resume the session, but the snapshot has no prompts, a question is still declined at once (outcome undelivered, destination refused), a flagged command still waits approvals.timeout and is refused (the Engine's five-second timeout, not a shorter refusal), clarify.respond is unknown on that socket and approval.respond does not take the prompt's params. The dashboard and the gateway are separate processes; the viewer is attached inside the gateway process, whose ticket-gated native socket only the Desktop, the CLI and a process inside the Engine (gtmworks's plugin) can open
question 8: made the shared space cs-57a46cad8f72435aaef80c0ed8e0ee4c (soul_set true) with no Run API key, and sender's Bot Chat local-d2be46fa10f753e8d717c4d3bd8bb62291962a921d14734e246e24c35502d2ac
question 8: the root profile: the ack {"status": "queued", "delivery_id": "e8797b72133f9504f139b3c98bd9a048c664c1589eb0b394c3ecdb65e6eeac24", "to": "@hermes", "detail": "Durably queued for the live Bot Chat owner. Do NOT wait or resend; finish your turn.", "; its Bot Chat local-12151cc830058c6015578920a2bd668af7452ff5191dcc1952b8873385ad8547 now holds "Message from 🤖 Sender Analyst (@sender): Send me 4f02a2ca." and its answer "root answers 4f02a2ca"; its turn was offered tools ["clarify","delegate_task","execute_code","kanban_attach","kanban_attach_url","kanban_attachments","kanban_block","kanban_comment","kanban_complete","kanban_create","kanban_heartbeat","kanban_link","kanban_list","kanban_request_changes","kanban_request_review","kanban_show","kanban_unblock","memory","patch","read_file","search_files","skill_manage","skill_view","skills_list","terminal","vision_analyze","web_extract","web_search","write_file","tool_search","tool_describe","tool_call","message_agent"] and the section true; the reply came back as process_complete
YES question 8-root: the root profile is a valid target: the Engine mints its Bot Chat, runs a turn there with the message attributed, offers that turn the profile's own tools (message_agent among them) and the roster section (a non-Bot profile becomes a Bot Chat sender once messaged), answers, and the answer returns to the sender
question 8: the shared space: its Run API answered 401 gateway_auth_failed; the message ack {"status": "queued", "delivery_id": "ad5748d21904c1934a4b661ccbea27dee438660b08cdce35ec2b843104d343f5", "to": "@cs-57a46cad8f72435aaef80c0ed8e0ee4c", "detail": "Durably queued for the live Bot Chat owner. Do NOT wait or ; its Bot Chat local-391f8ae4f09a13794f7c7086ecd3b1940fccf1df365afedf088a810c5f291c5b now holds "Message from 🤖 Sender Analyst (@sender): Send me c219604e." and its answer "space answers c219604e"; its turn was offered tools ["clarify","delegate_task","execute_code","kanban_attach","kanban_attach_url","kanban_attachments","kanban_block","kanban_comment","kanban_complete","kanban_create","kanban_heartbeat","kanban_link","kanban_list","kanban_request_changes","kanban_request_review","kanban_show","kanban_unblock","memory","patch","read_file","search_files","skill_manage","skill_view","skills_list","terminal","vision_analyze","web_extract","web_search","write_file","tool_search","tool_describe","tool_call","message_agent"]; the reply came back as process_complete
YES question 8-space: a profile made as the Company's shared space (no Run API key) is a valid target too: its Run API refuses every Run, yet the agent-to-agent door mints its Bot Chat, runs a turn there with the profile's own tools (message_agent among them), answers, and the answer returns to the sender
question 9: the Company knowledge in cs-57a46cad8f72435aaef80c0ed8e0ee4c: made true, locked {"ok":true,"name":"company-knowledge","locked":true}; a message to the space asking for a rewrite was delivered; its turn was offered skill_manage true
question 9: the rewrite answered "{\"success\": false, \"error\": \"Refusing patch: Skill 'company-knowledge' is locked by the user, so the agent cannot change it: skill_manage, write_file, patch and terminal all refuse. Don't retry or work around it (no copying it under another name); tell the user what you would change. They can unlock it with `hermes curator unlock company-knowledge` or the lock switch in Desktop.\", \"_locked\": true}"; the Skill still reads as it was; the reply came back as process_complete
YES question 9-space-lock: the Company knowledge Skill is locked on the shared space itself with the Engine's own lock route: a message to the space is delivered and its turn is offered skill_manage, and the rewrite is refused by the lock, so what every Agent reads stays as it is
question 8: the Engine's ui_meta hidden flag (not the Desktop's own local hide): written true; the message ack {"status": "queued", "delivery_id": "5d9cacedb0e1fd13b7461efdc6be6f7d9ab0106337db5a35f7c7e1814244b04b", "to": "@cs-57a46cad8f72435aaef80c0ed8e0ee4c", "detail": ; its reply came back yes
YES question 8-hidden: the Engine's ui_meta hidden write does not stop the delivery: the roster and dispatch never read it for a target; the Desktop's actual hide is local display state, and its source says a hidden bot keeps working and stays mentionable
question 8: the shared space's own instructions (its SOUL) are in 4 of 59 kept model requests; its turn still ran and answered
YES question 8-instructions: the target's own instructions reach its prompt (measured) but stop nothing: the Engine delivers the message and starts the turn; only the target itself could refuse in its answer, after the work has started
question 8: made the fresh target cs-bea523450cfd4ad6b6a6d32c3635183e (soul_set false) and wrote its protocol switch off 200 before any delivery
question 8: with the protocol switch off on a fresh target before its first turn: the message ack {"status": "queued", "delivery_id": "754681de246da0ff01dc678cfa27861bdc7cbc01ebd3e468e84503705d7061c8", "to": "@cs-bea523450cfd4ad6b6a6d32c3635183e", "detail": ; its first turn was offered tools ["clarify","delegate_task","execute_code","kanban_attach","kanban_attach_url","kanban_attachments","kanban_block","kanban_comment","kanban_complete","kanban_create","kanban_heartbeat","kanban_link","kanban_list","kanban_request_changes","kanban_request_review","kanban_show","kanban_unblock","memory","patch","read_file","search_files","skill_manage","skill_view","skills_list","terminal","vision_analyze","web_extract","web_search","write_file","tool_search","tool_describe","tool_call"]; its answer "fresh answers c9de389c"; the reply came back process_complete
YES question 8-target-switch: a target's protocol switch off before its first turn is read at that agent's start: the target's own Bot Chat is offered neither message_agent nor the section, yet the delivery still runs and the reply returns; the switch changes what the target offers, not what it accepts
question 8: with the protocol switch off on a fresh sender before its first turn: it was offered message_agent false and the section false
YES question 8-sender-switch: the protocol switch is read at the sender agent's start and removes its own tool and section; it is not a per-target exclusion, and a switch on every profile turns the whole team chat off (a live agent keeps its tool until it restarts)
question 8: with the sender's bot loop guard at 1, its next send answered "{\"error\": \"This bot-to-bot exchange already reached its limit of 1 messages (gateway.bot_loop_guard.max_hops), so nothing was sent. Do not retry; finish your turn and tell your user where it stands.\", \"reason\": \"unknown\"}"
YES question 8-loop-guard: the Engine's bot loop guard caps a bot-to-bot chain (gateway.bot_loop_guard.max_hops, 4 by default): it refuses any further send once the chain is spent, but it keeps no profile out and a person's internal_notification message does not end the chain
question 8: the roster entry (DELETE /api/profiles/cs-57a46cad8f72435aaef80c0ed8e0ee4c answered 200): the next send answered "{\"error\": \"No teammate named 'cs-57a46cad8f72435aaef80c0ed8e0ee4c' on this install, on a connected machine, or on a registered peer. Pick a name from the roster (roles are listed in your system prompt).\", \"reason\": \"unknown\", \"teammates\": [\"hermes\", \"alpha\", \"beta\", \"cs-bea523450cfd4ad6b6a6d32c36351"
YES question 8-roster: removing the target from the live roster does stop the delivery, and the only Engine route that does it deletes the profile: there is no non-destructive per-profile exclusion
question 8: with every profile unmarked (the install is no longer Bot-Mode-managed), a fresh Bot Chat was offered message_agent false and the section false
YES question 8-gate: the install-wide gate is the only other stop: with no profile marked as a Bot, is_bot_mode_managed is false and every Bot Chat loses the tool and the section; that is the whole team chat, not a way to keep one profile out

VERDICT shared permanent chat with names: usable with a named change — the Engine makes, keeps and queues one Bot Chat per Agent with no Desktop, but keeps no person's name (gtmworks keeps delivery_id → Member per message), streams nothing live for a Bot Chat turn (only run.completed: the screen reads the turn from the session) and cannot stop one (Stop cancels the Run, the turn finishes)
VERDICT a Routine's result in the chat: usable as shipped — deliver "bot-chat" instead of "local": the result arrives by itself within a minute of the run, [SILENT] leaves nothing, a failure notice arrives as a diagnostic turn; each result costs one more model turn, the Agent's answer to it
VERDICT Agent-to-Agent messages: usable with a named change — message_agent is delivered and answered under the install's managed ssh backend (its delivery runs on the Engine, never in the Work sandbox), and the reply is written into the sender's Bot Chat at once, but with no Desktop nothing wakes the sender: gtmworks starts a Run in the sender's Bot Chat when the reply lands
VERDICT a team chat turn and a person: usable with a named change — without a viewer attached the Engine refuses a question at once (outcome undelivered) and a flagged command waits approvals.timeout (300 s) and is denied; with a viewer attached the turn waits (the question's prompt on the session with timeout_s 3600, the command's with 300) and the person answers it there. A client on the management listener's socket is NOT that viewer (#1052, question 7f): the dashboard is a separate process, so it sees no prompt, the question is still declined, the flagged command still waits and is refused, clarify.respond is unknown there and approval.respond does not take the prompt's params. The viewer must be inside the gateway process, whose ticket-gated native socket only the Desktop, the CLI and a process inside the Engine can open; gtmworks's plugin is the way in. Without that change the team chat cannot ask a person anything
VERDICT a message to a profile that is no Agent: no limit, by Omar's decision (ADR 0020, vault decision 0095) — marking any profile makes message_agent live on the whole install: an Agent messages the root profile and the Company's shared space (whose Run API refuses every Run), and the Engine mints their Bot Chats, runs turns there with message_agent offered, and carries the answers back. No Engine setting keeps such a profile out: hiding is presentation, its instructions only reach its prompt, the protocol switch is the sender's and takes the team chat with it, and only deleting the profile from the live roster stops a delivery. Agents keep the Engine's full power and no gate is added; the one harm that matters, a rewritten Company knowledge, is closed by the Engine's own lock on the Skill in the shared space (question 9).
```
