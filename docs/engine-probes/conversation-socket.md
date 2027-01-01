# Can a private Conversation run on the Engine's JSON-RPC socket, as Hermes Desktop drives a chat? (#1313)

**Yes, and gtmworks can already open the socket.** It uses the path and the key it uses for the Screen. Over the
management listener's `/api/ws` the pinned Engine ran a whole chat for a profile, with:

- a turn's live events, each with a sequence number;
- Stop and steer;
- a model for one session only, kept after the socket closes and after the Engine restarts, and a reasoning effort for
  one session, kept until the Engine restarts;
- its approvals, answered once or denied, with "for the rest of the session" offered and accepted;
- the profile's commands and Skills, including a Skill added while the Engine ran;
- the session's usage and context;
- the missed events played back after a dropped socket.

gtmworks's plugin gate held on a socket turn as on a Run, everywhere the probe tried it. The chat is stored where a Run's chat is stored and
reads back the same way.

The cost is who owns the turn. A session made on the socket belongs to the socket's host: the Run API refuses a turn on
it. A turn started by a Run cannot be stopped from the socket. A model set on the socket is not the model a later Run of
that session uses. An approval of a socket turn is asked only of a socket attached at that moment. So gtmworks cannot
start turns by Run and add the socket's extras around them. The socket's extras come only with turns run on the socket,
and then gtmworks has to hold the socket open itself.

Measured on 2026-12-03 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified. It ran on a throwaway Engine with the fake model of
`engine-stack/`, on a network with no route out. The Engine had this release's managed configuration
(`scripts/engine-managed.yml`, its `.env` and the file-sync hook) and gtmworks's plugin (`lib/engine/gtmworks-plugin`),
mounted where the template mounts them. The team-tools probe's throwaway plugin (`team-tools/plugin`) was enabled beside
them: its `probe_guarded` tool has a `pre_tool_call` hook that asks the Engine's approval, a new rule key for each call
(`plugin-approval.md`). Nothing of production was touched, and no install.

The probe opens the socket with gtmworks's own `engineSocket` (`lib/engine/transport.mjs`), with
`search: {token: <the Engine key>}`, as `lib/engine/bot-chat.mjs` opens it for `profiles.configure`. Then it drives one
profile's chat as Hermes Desktop does: `client.capabilities {server_requests: true}` on `gateway.ready`, then
`session.create`, `prompt.submit` and the other methods named below. The Engine's events and requests come back on the
same socket. It reads the stored chat with the routes `conversation-read.md` reads, and starts Runs as gtmworks starts a
Conversation's turn (`POST /p/<profile>/v1/runs` with `session_id`).

Run it again with `sh docs/engine-probes/conversation-socket/run.sh` (about two minutes; the probe restarts the Engine
once). It stands up the throwaway Engine, runs `conversation-socket/probe.mjs`, prints the lines in section 4, and
removes every container, volume and network it made. The answer lines hold no ids and no times, so two runs print the
same answers; the stack's header lines, which name its addresses, are left out of section 4. The probe exits non-zero when a step fails, not when an
answer differs from this record: compare the lines by hand at a pin bump. The fake Engine the tests run against speaks
this socket from these lines (`tests/fake-hermes-socket.mjs`, #1462): `tests/engine-chat-socket.test.mjs` drives it as the
probe drives the Engine and compares its answers with the lines of sections 1, 2, 4, 5, 7 and 8, lines 6.1 and 9.1, lines 10.2, 10.3, 10.7, 10.8 and 10.10, section 14's lines 14.1 (its keys), 14.4 to 14.6, 14.7 (its messages), 14.8 to 14.12, 14.14 and 14.15, lines
15.1 and 15.3 to 15.6, the 17.x lines it plays (#1502), and part 11's lines 19.1, 19.2 and 19.4 to 19.10 (#1504; not 4.8 to 4.11, which read the plugin inside the real Engine, nor 7.8, a model of the session's own,
nor 15.2, the Engine's own waits before a rate limit ends the turn, which the fake does not play, nor 19.3, the export route's read of the cut rows; lines 5.1
and 5.2 are compared without their counts, 138 pairs and 110 items, which the fake does not hold: check those by hand),
so a line that changes
here at a pin bump fails that test until the fake learns it. On a rootless Docker run it as `STACK_PUBLISH=1 STACK_INTERNAL=0 sh docs/engine-probes/conversation-socket/run.sh`.

The socket's two ids: `session.create` answers a live `session_id` (eight hex characters, the one every method and event
uses) and a `stored_session_id` (the id of the session row, the one gtmworks's session routes use). `session.resume`
takes the stored id and answers a live one.

# 1. The nine questions, answered

## 1. A turn, start to end

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| Open | `GET /api/ws?token=<Engine key>` on the management listener (port 9119), through `engineSocket` | First frame `{"method":"event","params":{"type":"gateway.ready", …}}`. With no token, or a wrong one, the socket is refused. |
| Say it answers questions | `client.capabilities {server_requests: true}` | `{server_requests: [approval, clarify, display.install.sudo, preview.act, preview.read, secret, setup_beat, sudo, terminal.read, theme.apply, theme.pick, tour, vault.code, vault.save_login, vault.unlock_prompt, window.read], …}` |
| Create | `session.create {profile: "chat"}` | `{session_id, stored_session_id, message_count, messages, info: {model, tools, skills, profile_name, …}}` |
| Send | `prompt.submit {session_id, text}` | `{status: "streaming", user_row_id: <number>}` at once; the turn runs after it. |
| Events | none to call: they come on the socket as `{"method":"event","params":{type, session_id, payload, seq}}` | For a turn that called one tool and replied: `session.info`, `message.start` (with `turn_id`), `session.title`, `thinking.delta` (a status line), `tool.generating`, `tool.start` (name and arguments), `tool.complete` (name, arguments, duration and the tool's answer, parsed), `session.usage`, `message.delta` (the text), and the end of the turn: `message.complete {text, usage}`. Every event of the turn has a `seq`. Events with no `session_id` (`sessions.changed` and others) come on the same socket. |

The key is the Engine key gtmworks already holds. The install gives the Engine one key as both `API_SERVER_KEY` and
`HERMES_DASHBOARD_SESSION_TOKEN` (`scripts/engine-template.yml`). The address is the management listener's. **So the path
`lib/engine/transport.mjs` opens for the Screen carries a whole chat, with no new secret.**

This socket is not the gateway's socket that `team-chat-viewer.md` found on loopback only. That one is the messaging
gateway's, where a Bot Chat's turns run. This one is the dashboard's own chat backend (`tui_gateway`), served by the
management listener. Its sessions run in the dashboard's process, and their row reads `source: tui`.

## 2. Stop and steer

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| Steer a turn that calls a tool | `session.steer {session_id, text}` while the slow fake model holds the turn's first call | `{status: "queued"}`. The text is put after the tool's answer as a user row of its own (`display_kind: steer`), and the turn ends answering it: `"steered"`. The session holds `user, assistant (tool call), tool, user (steer), assistant`. |
| Steer a turn with no tool | the same, while the model writes its only answer | `{status: "queued"}`. The turn ends with its first answer. The steer is then taken as the next turn of its own and answered. |
| Stop | `session.interrupt {session_id}` while the fake model holds the turn for 30 s | `{status: "interrupted"}`, then `message.complete` with empty text. The session keeps the person's message and an assistant row `display_kind: failed_turn`, "Your request was not processed. Send it again if you still want me to carry it out." The next turn runs as usual. |

The pinned Engine also has `session.redirect`, which cancels only the model's current call and keeps the work. Read in
code (`agent/interrupt_control.py`), not run.

## 3. A model of the session's own

Run with two sessions, A and B, of one profile whose model is `fake-model`. Each turn's model was read in three places:

- the fake model's own record of the call;
- `session.usage`;
- the stored session row.

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| Set A's model | `config.set {session_id: A, key: "model", value: "fake-model-b"}` | `{value: "fake-model-b", scope: "session", warning: "…not found in this custom endpoint's model listing…"}` |
| Set A's reasoning | `config.set {session_id: A, key: "reasoning", value: "high"}` | `{key: "reasoning", value: "high"}` |
| The next turn | `prompt.submit` on each | A ran on `fake-model-b`, in all three places, with reasoning `high` in `session.info` and in the stored row's `model_config`. B ran on `fake-model`. The profile's model stayed `fake-model`. |
| The model's view | | A's next call carries a note from the Engine: "[System: The active model for this chat has changed to … via provider custom. From this point …". |
| After the socket closed | a new socket, `session.resume {session_id: <stored id>, profile}` on each | A ran on `fake-model-b`, B on `fake-model`. |
| After the Engine restarted | the same | `session.resume` answers A `info.model: fake-model-b`, B `fake-model`. The next turns ran on the same models. A's stored row still holds reasoning `high`, but its `session.info` says no reasoning effort after the restart. The fake model does not record which effort a call carried, so this probe cannot say which one the turn used. |
| A new session | `session.create` | Starts on the profile's `fake-model`. |
| No session | `config.set {profile, key: "model", …}` | Error `4001`: "config.set model requires a live session; to change the profile default run /setup, or use the Models page…" |

So the model stays with the session after the socket closes and after the Engine restarts. The reasoning effort does
not come back to the live session after a restart on this Engine.

## 4. An approval

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| Asked | a turn that calls `probe_guarded` (through `tool_call`) | The Engine sends the client a **request**: `{"id": "srq-…", "method": "approval", "params": {session_id, request_id, command, description, pattern_key, pattern_keys, allow_session, allow_permanent, choices: [once, session, always, deny], timeout_s: 300}}`. It is not an event. |
| Read it | `approval.pending {session_id}` | The pending approvals, each with `request_id`, `command`, `description`, `pattern_key(s)`, `allow_session`, `allow_permanent`, `timeout_s`. |
| Allow once | the reply to the request: `{"id": "srq-…", "result": {choice: "once"}}` | The tool ran. |
| Deny | `approval.respond {session_id, request_id, choice: "deny"}` | The tool did not run: "BLOCKED: Action denied by user. …" |
| For the rest of the session | `approval.respond {…, choice: "session"}` | Accepted, and the tool ran. The next call asked again, because the probe's hook gives each call a new rule key (`plugin-approval.md`, A6). So this run does not show "session" letting a later call through; a rule key that stays the same for a tool would. |
| No client to ask | a socket that never sent `client.capabilities` | No request reached it, and the tool did not run: "BLOCKED: Action approval was withdrawn before the user answered (the attached client cannot answer approval requests …". |
| A question of three parts | a turn that calls `clarify {questions: [{question, choices}, …]}` | One request, `clarify {session_id, questions: [{qid, question, choices, multi_select}]}`, `q0` to `q2`. The first choice carries the Engine's `(Recommended)` label; the tool's result gives `choices_offered` without it. |
| Each part | `clarify.lock {request_id, question_id, answer}` | `{status: "ok", remaining: [<the qids still open>]}`. `answer: null` skips that part, and the last lock settles the request. An unknown question id is error `4002` (read in code). |
| The tool's answer | the stored tool row | `{responses: [{question, choices_offered, status, user_response}], outcome: "submitted"}`, each status `answered`, `skipped` or `unanswered`. |
| A part answered late | `clarify.lock` after the last part | `{status: "expired"}`. |
| A stop while an approval waits | `session.interrupt` during the turn | The turn ends empty, and the waiting request is withdrawn on the wire: `request.cancel {id, method, reason}`, reason `"interrupted"`. |

**The plugin's gate held on a socket turn as on a Run, everywhere the probe tried it.** The run that shows it: in a
socket session and in a Run's session of the same profile, both unmarked, `manage_connections {action: "authorize"}` got the same refusal from
gtmworks's `pre_tool_call` hook. The run of 2026-12-03 read "Only an Administrator of this Company can connect an App. Ask an
Administrator to connect it on the Apps screen."; the run of 2026-12-05 (#1493) reads the plugin's newer words, "Apps are
connected on the Apps screen only, by an Administrator of this Company: …" (`lib/engine/gtmworks-plugin/connections.py`),
again the same on the socket and in a Run. Both turns' system prompts held the same rule section (`## Plugin Context:
gtmworks-rule`, `## Publishing and spending`, `## Doing the work`, `## Connecting an app`). "An Agent never approves,
publishes or spends" is that rule section, which a socket turn gets as a Run does; no publishing or spending tool was
run. An Agent approves nothing on the socket either: the approval is a request to the client, which only the person's
side answers.

The plugin finds a session's Administrator mark by the session id its tools and hooks are given. In a socket turn that
is the stored id: `probe_guarded` was given the session's `stored_session_id` (line 4.2 of the run). So gtmworks would
mark a socket session by its stored id. Not run: the probe marked no session.

## 5. The commands list

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| The list | `commands.catalog {session_id}` | `{pairs, sub, canon, commands, categories, skills, skill_count, warning, plugin_discovery_error, plugin_commands}`: 138 command pairs and the profile's 40 Skills. |
| Completion | `complete.slash {session_id, text: "/"}` | 110 items of kind `command`, each `{text, display, meta, kind}`. |
| Run a command | `slash.exec {session_id, command: "/help"}` | `{output}`, the list of commands as text. |
| A Skill added while the Engine runs | `POST /api/skills?profile=chat {name, content}` on the management listener, then the same two calls | `complete.slash {text: "/probe-socket"}` gives `/probe-socket-skill` of kind `skill` at once. **No restart.** `commands.catalog` answers the catalogue it had, rebuilds it behind that answer (since Hermes v1.1.0, line 5.4) and, once the new one differs, tells every connected socket `skills.changed`, an event of no session with an empty payload (`tui_gateway/methods_tools.py`, `command_discovery.py`; the change watcher tells it too). The next `commands.catalog` lists the Skill (line 5.4a), so gtmworks reads an open "/" list again on that event (#5068). |
| Run a Skill with `slash.exec` | `slash.exec {command: "/probe-socket-skill"}` | Error `4018`: "skill command: use command.dispatch for /probe-socket-skill". A Skill is sent with `command.dispatch`, which v0.23.0's Desktop calls. |
| The whole catalogue (#1490) | `commands.catalog`, its categories but "Plugin commands" and "User commands" | 98 built-in commands in 6 categories, and 25 aliases. Kept, with each command's category and words, in `conversation-socket/commands.json`, which `tests/engine-commands.test.mjs` holds `lib/engine-commands.mjs` to: every one has a written Role. |
| Run a Skill (#1490) | `command.dispatch {session_id, name: "probe-socket-skill", arg: "on this request …"}` | `{type: "skill", message, name, display}`. `message` is the Skill's whole text under the Engine's header (`[IMPORTANT: The user has invoked the "probe-socket-skill" skill …]`), with the request; `display` is `/probe-socket-skill on this request …`. **It runs nothing:** the client sends `message` as the turn, with `prompt.submit`, as Desktop does (`use-prompt-actions/slash.ts`). That turn ran, and the fake model was asked with the Skill's words. |
| The Skill's turn, read back | `GET /api/sessions/<id>/messages?profile=` and `session.history` | The management route gives the person's message as the Skill's whole text (`content`). Only the socket's `session.history` gives it back as it was typed (`/probe-socket-skill on this request …`, `display_kind: skill_invocation`, `tui_gateway/session_history.py`). |
| A built-in sent to `command.dispatch` | `command.dispatch {name: "help"}` | Error `4018`: "not a quick/plugin/bundle/skill command: help". A built-in runs with `slash.exec`. |
| A built-in that writes a message | `slash.exec {command: "/plan a launch week"}` | `{type: "send", message}`: as for a Skill, the client sends `message` as the next turn (`/plan`, `/queue`, `/learn`, `/init`, `_SLASH_BUILTINS` in `tui_gateway/methods_tools.py`). |
| What the socket's client may run | `slash.exec {command: "/whoami"}` | "You: cli (local terminal) … Slash commands: all available": the Engine gates no command for a socket client, so gtmworks's written Roles are the only gate. |
| `/pet`, `/hatch`, `/battery` (#1507) | Read in the pinned image's code, not run | All three are `cli_only` (`hermes_cli/commands.py`): `slash.exec` hands them to the terminal's own handler, which writes the profile's `display.pet` or `display.battery` and prints a line. The mascot is drawn only by the terminal's status bar and by Desktop's own window (`apps/desktop/src/components/pet/floating-pet.tsx`, from `pet.info`); `/hatch` makes a pet with image calls (`agent/pet/generate`); the battery is the Engine machine's own (`agent/battery.py`, `psutil`). No reading of the battery reaches a browser, and the Engine draws no mascot for one: `lib/engine-commands.mjs` hides all three for everyone (`/pet` terminal, `/hatch` money, `/battery` engine). |

## 6. Read-outs

| Method and parameters | What the Engine answered |
| --- | --- |
| `session.usage {session_id}` | `{model, input, output, reasoning, prompt, completion, total, calls, context_used, context_max, context_percent, context_source, context_estimated, compressions, avg_latency_s, avg_tps, active_subagents}`. The same object comes with each turn's `message.complete` and as a `session.usage` event. |
| `session.context_breakdown {session_id}` | `{categories, estimated_total, context_max, context_percent, context_used, context_source, context_estimated, model, context_files}`. The categories are `system_prompt`, `tool_definitions`, `subagent_definitions` and `conversation`, each with its tokens. The context file is `SOUL.md`. |
| `session.history {session_id}` | `{count, messages}`, each `{role, text, timestamp, row_id}` |

## 7. The record gtmworks keeps

| Step | What the Engine answered |
| --- | --- |
| Where a socket session is stored | In the profile's session store, beside a Run's. `GET /api/sessions/<stored id>?profile=` reads it, `source: tui`. It is in the profile's session list. `GET /api/sessions/<id>/messages?profile=` gives its turn as a Run's: `user, assistant (tool call), tool, assistant`, rows of the one shape that route gives every message. **The read `conversation-read.md` describes returns it the same way.** |
| A Run on a session the socket made | `POST /p/<profile>/v1/runs {input, session_id: <stored id>}`: **409 `permission_denied`**, with the socket open and after it closed. |
| The socket on a session a Run made | `session.resume {session_id: <the Run's session>, profile}`, then `prompt.submit`: the turn ran. The session holds the Run's turn, the Engine's `session_meta` row, then the socket's turn. |
| Then a Run again | `POST /p/<profile>/v1/runs` on that session: 202, the Run ran. |
| A model set on the socket, then a Run | `config.set {session_id, key: "model", value: "fake-model-b"}` on the socket, then a Run of the same session: the Run ran on **`fake-model`**, the profile's model, and the stored row says `fake-model`. A Run does not take the model the socket set. |
| A Run's turn stopped from the socket | A Run held by the slow fake model, then `session.interrupt` on the socket's live session of the same stored session: `{status: "interrupted"}`, but the Run still reads `running` 8 s later. The socket stops only a turn it runs itself. |

So one session can take one turn by the Run API and the next by the socket, only when a Run made it. A session the
socket made takes no Run.

## 8. A dropped socket

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| The socket closes mid-turn | | The turn goes on. Its reply is stored. |
| Back | a new socket, `session.resume {session_id: <stored id>, profile}` | The same live `session_id` as before, `info.running: true`. |
| The missed events | `session.events.since {session_id, last_seen: <the last seq seen>}` | `{events, latest_seq, truncated: false, count, epoch, open_requests}`. The events are the ones the closed socket missed: `thinking.delta`, `message.delta`, `message.complete` with the reply, `session.title`, `session.info`. `open_requests` holds any question still waiting. |
| Sessions on one socket | four sessions, a turn in each at once | All four answered. |
| Sockets at once | sixteen sockets opened together | All sixteen got `gateway.ready`. |

The pinned Engine sets no limit on sockets. Read in code (`tui_gateway/ws.py`), not run beyond sixteen: each socket
queues at most 256 calls (`_WS_DISPATCH_QUEUE_MAX`). When a socket closes, the sessions it made with
`close_on_disconnect` are closed. The others are detached until a grace window ends, and a `session.resume` keeps them.

## 9. What the pinned Engine lacks

- The pinned Engine's socket table holds **261 methods** (`tui_gateway.server._methods`, read in the image), and its
  contract (`apps/shared/src/gateway-contract.openrpc.json`) declares the same 261. The ticket's 286 was not found by
  either count.
- `session.model` and `session.rewind` answer `-32601` "unknown method … not available on this Hermes backend". A
  session's model is `config.set {session_id, key: "model"}` (question 3). The pinned Engine's Desktop goes back in a
  chat with `prompt.submit`'s `truncate_before_*` parameters and `session.branch`, run in part 11 (#1504).
- Every method this probe called answered: `approval.pending`, `approval.respond`, `client.capabilities`,
  `command.dispatch` (#1490), `commands.catalog`, `complete.slash`, `config.set`, `prompt.submit`, `session.context_breakdown`, `session.create`,
  `session.events.since`, `session.history`, `session.interrupt`, `session.resume`, `session.steer`, `session.usage` and
  `slash.exec`.
- **Not answered as the ticket asks.** Desktop v0.23.5's own calls were not read: Docker Hub refused the image pull
  (its rate limit), and the tag's Desktop source was not fetched. What was read instead, not run: its contract (`apps/shared/src/gateway-contract.openrpc.json` at tag `v0.23.5`) declares 265
  methods. The four the pinned Engine lacks are `bot_delivery.list`, `client.activity`,
  `shared_metrics.desktop_long_frames` and `vault.preview.fill`, and two events, `groups.changed` and `plugin.card`. None
  is for items 1 to 8, so a v0.23.5 Desktop could call nothing for them that the pinned Engine lacks. The pinned image's
  own Desktop (`apps/desktop`) names every method items 1 to 8 use.

## 10. Voice (#1496)

Run on 2026-12-05 on the same pinned image, as section 10 of the run. The Engine's container has no sound device, as an
install's has none, and the stack has no route out.

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| Status | `voice.toggle {action: "status"}` on the socket | `{enabled: false, available: false, audio_available: false, stt_available: false, record_key, tts, details}` |
| Record | `voice.record {action: "start", session_id}` | With voice mode off, error `4015`. After `voice.toggle {action: "on"}` (which answers the stop hint `Say "stop" to end the voice chat.`), error `5025`: "Voice mode requires sounddevice and numpy." |
| Speak | `voice.tts {text}` | `{status: "speaking"}`, and no event or sound reached the socket: it plays on the Engine's own speaker. |
| The profile's options | `GET /api/config?profile=` | `voice.voice_chat_mode "chained"`, `silence_duration 3`, `thinking_sound true`, `barge_in true`, `stop_phrases ["stop"]`, `max_recording_seconds 120` |
| GPT-Live's state | `GET /api/audio/voice-live/status?profile=` | `{ok, mode, available, reason, model: "gpt-live-1", voice}`, never a key. `mode` follows `voice.voice_chat_mode`; `available` is true once the profile holds `OPENAI_API_KEY` (or `VOICE_TOOLS_OPENAI_KEY`, or `voice.gpt_live.api_key`), whatever the mode. |
| GPT-Live's session | `POST /api/audio/voice-live/session?profile= {sdp, history}` | With no key, `503` "GPT-Live needs an OpenAI API key". With a key, the Engine itself calls `<voice.gpt_live.base_url>/live/sessions` with it: the probe's base URL was the fake model's, which answered 404, and the Engine answered `502` "GPT-Live session creation failed (404)". The key never leaves the Engine. |
| Transcribe, speak | `POST /api/audio/transcribe`, `POST /api/audio/speak` | With no provider, `400` "No STT provider available…" and "No TTS provider available…", as `lib/engine/speech.mjs` already reads them. |

**What gtmworks takes from this.** The socket's voice methods hold the microphone and the speaker of the Engine's own
host: Hermes's terminal and a Desktop on the same machine use them. In an install the Engine has neither, and nothing of
a recording or a spoken reply reaches a client. So a live voice conversation is held as Hermes Desktop holds it for a
remote Engine (`apps/desktop/src/app/chat/composer/hooks/use-voice-conversation.ts`, `use-voice-live-conversation.ts`):
the page records, the Engine transcribes (`/api/audio/transcribe`), the words go as an ordinary turn of the
Conversation, and the reply is spoken by the Engine (`/api/audio/speak`). GPT-Live is the same Desktop path: the page's
WebRTC offer goes to the Engine, which opens the session with the Company's key; each request the voice model hands back
is a turn of the Conversation. Nothing is called on the socket for voice, and `voice.voice_chat_mode` is the
Administrator's switch.

## 11. A branch (#1491)

Hermes Desktop's "branch from here" (`tui_gateway/methods_session_branch.py`), run on 2026-12-05 on the same pinned image.
`session.branch` takes a live session and copies the first `count` rows of its history that a person reads (a person's
or an Agent's row with words; a tool's row and a call with no words are not copied) into a new stored session of the
same profile. gtmworks counts those rows in the session's messages route, the read `lib/engine/sessions.mjs` makes, up
to the reply a person branches from.

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| Branch | `session.branch {session_id, count, name, idempotency_key}` on the parent's live session | `{session_id, stored_session_id, title, parent, message_count, info, messages}`. `parent` is the parent's stored id; `title` is the `name` sent; `message_count` is `count`. |
| The new session | `GET /api/sessions/<id>/messages` | The carried rows, the last of them the reply branched from. Each keeps the parent's `message_uid` and `timestamp`. |
| Its stored row | `GET /api/sessions/<id>` and the profile's list | `parent_session_id` is the parent's stored id on both, and `started_at` is after the last carried row. |
| Asked again | the same call with the same `idempotency_key` | The same session. |
| A turn in it | `prompt.submit` on its live id; later `session.resume` of its stored id on another socket | Each turn ran there; the parent's rows are as before. |
| Nothing to copy | `session.branch` of a session with no message | Error `4008`, "nothing to branch — send a message first". |

So the Engine keeps where a branch parts: its row names the parent, and its last carried row is the reply, under the
same `message_uid`. gtmworks stores neither (ADR 0033): its row for the new Conversation names only its person, its
Agent and its session.

## 12. The wake word (#1506)

Run on 2026-12-06 on the same pinned image, as section 12 of the run, with the socket's wake methods
(`tui_gateway/methods_voice.py` `wake.*`, `tools/wake_word.py`) called as Hermes Desktop's renderer calls them for a
remote Engine (`apps/desktop/src/store/wake-word.ts`, `src/lib/wake-client-capture.ts`): surface `gui`, client capture.

**How Desktop detects the wake word.** Not in the renderer. The Engine runs the detector (openWakeWord with the bundled
`hey_hermes` model). An Engine with no microphone arms it with client capture: the Desktop opens the microphone
(`getUserMedia`), brings it down to 16 kHz mono, cuts it into 80 ms frames of 16-bit PCM and sends them with
`wake.feed`. When the detector hears the phrase it pauses and sends `wake.detected` on the connection that armed it; the
Desktop then starts its voice conversation and, once it ends, calls `wake.resume`. Everything the renderer does runs in
a browser, so a page can hold it as Desktop holds it.

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| Status | `wake.status {surface: "gui", client_capture: true}` | `{available, enabled, listening, capture: "client", phrase: "hey hermes", provider: "openwakeword", frame_length: 1280, sample_rate: 16000, hint}`. On the launch profile as an install makes it, `available` is false: "Wake word needs speech-to-text configured". |
| Arm | `wake.start {surface: "gui", client_capture: true, persist: true}` | Refused `{started: false, reason: "unavailable", hint}` while `available` is false. |
| A profile named | `wake.status {profile}`, the Agent's profile holding speech-to-text | The same: the wake methods are not profile-scoped (no `_profile_scoped`), so they read the Engine's launch profile only. |
| Not armed | `wake.feed`, `wake.stop` | `{fed: false, reason: "not_owner"}`, `{stopped: false, reason: "not_owner"}`. |
| The launch profile | `stt` and its key set on the launch profile | Still `available: false` until the Engine restarts; after it, `available: true`. |
| Arm again | `wake.start {persist: true}` | Error `5026`: the detector is installed at first use (`uv sync`), and the probe's stack has no route out. `wake_word.enabled` is now `true` on the launch profile: the gesture writes it, and without it every arm is refused `disabled`. |

Read in the code, not run here (the detector could not install): the listener is one per Engine. The first connection
to arm it owns it until `wake.stop`, its own close or a failed stream; any other connection's `wake.start` answers
`{started: false, reason: "owned"}`. `wake.feed` takes base64 PCM of at most 64000 bytes (two seconds), 16 kHz only.

**What gtmworks takes from this.** The ear is built on the Engine's own listener (`lib/engine/wake.mjs`,
`lib/wake-stream.mjs`): gtmworks's web server holds one connection per listening page and feeds it what that page's
microphone hears, and nothing is detected or kept by gtmworks. The phrase is the Engine's label for what its detector hears
(`wake_phrase`: "purely cosmetic"); its bundled "hey hermes" names the Engine, which no page shows (#286), so the ear
says "the wake word" then, and shows a phrase only when it does not name the Engine. What the Engine lacks for a team is written on #1506 for
Omar: the listener reads only the launch profile, which gtmworks gives no speech-to-text, and it is one per Engine, so
one person of a Company listens at a time.

## 13. What a plugin adds around the box (#1503)

**The pinned Engine gives a web client nothing for them, so gtmworks builds nothing.** Read on 2026-12-06 in the source
of the pinned release (tag `v0.23.0` of `NousResearch/hermes-agent`, commit `2bd378ed1b8d6bf2192cb26e0a55ff3091e6bd19`),
not run: Docker Hub refused the image pull twice (`429 Too Many Requests`). The probe asks the questions that settle
it as lines 13.1 to 13.3 (`conversation-socket/probe.mjs`), in section 4's run of 2026-12-09.

What Hermes Desktop shows around the box for a plugin (A21 of the inventory, `docs/measurements/conversation-itself.md`) is not data the Engine sends. It is the plugin's desktop
half, `<plugin>/desktop/plugin.js`, plain ES module code that the Desktop's renderer loads and runs with the app's full
authority (`apps/desktop/src/contrib/runtime-loader.ts`: "this is NOT a capability boundary"). Its `register(ctx)` adds
React contributions to the composer's areas (`apps/desktop/src/app/chat/composer/contrib.ts`):

| What a person sees | Desktop area | What it is |
| --- | --- | --- |
| A banner above the box | `composer.top` (render) | A React component of the plugin's |
| A row in the attach menu | `composer.attachments` (data) | `{label, icon, run(ctx)}`: `run` is the plugin's function |
| Action pills | `composer.microActions` (data) | `{resolve(ctx)}`, a plugin function that returns the pills, each `{id, label, icon, run(sessionId)}` with `run` the plugin's function |
| A send rewritten | `composer.middleware` (data) | `{handler(draft)}`, a plugin function run in the renderer before `prompt.submit` |

| Where a client could get them | What the pinned Engine gives | Read in |
| --- | --- | --- |
| The socket, `/api/ws` | No method or event for any of the four. `plugins.list` answers `{plugins: [{name, version, enabled}]}`. `plugins.manage {action: "list"}`, the Desktop's Plugins hub, gives each plugin's row with `has_desktop_half` and `install_dir`: it says a desktop half exists, not what it shows, and that half is code. Neither gives a banner, a row or a pill to draw. The pinned contract's 261 methods hold no `composer` method; `plugin.card`, an event only v0.23.5 declares (section 9), is not in the pinned Engine. | `tui_gateway/methods_tools.py` (`_SIMPLE_RPCS`, `_plugins_list`), `apps/shared/src/gateway-contract.openrpc.json` |
| The management listener's `/api/desktop-plugins/*` | `404`: the routes are mounted with `route_on("desktop_plugins")`, which only the Webapp surface turns on, the browser-hosted Desktop a gateway serves when its `config.yaml` sets `webapp.enabled: true`. gtmworks's managed configuration (`scripts/engine-managed.yml`) does not, so its Engine's listener is the `gateway` surface, with `desktop_plugins=False`. | `hermes_cli/web_server_surface.py` (`POLICIES`), `hermes_cli/web_server.py` (its `include_router` of `desktop_plugins`), `gateway/run_api.py` (where it sets `ui_surface = "webapp"`), `gateway/webapp_listener.py` |

So a web client of gtmworks's Engine cannot read a plugin's banner, attach rows or pills, and even where the Webapp
serves the desktop half, what it serves is code to run with the page's authority, not a banner and pills to draw in
gtmworks's look. Running a plugin's code in a gtmworks page would let it act as the person signed in, past gtmworks's
gate (ADR 0033); drawing it needs a description the Engine does not give.

The middleware of A21 is the renderer's `composer.middleware`, not the Engine's: in Hermes Desktop it runs in the app,
so a web client that does not load the plugin's code runs none. What a plugin does to a send inside the Engine, its
hooks (`pre_llm_call`, `transform_llm_output`, `pre_tool_call` and the rest, `hermes_cli/plugins.py`), runs on a socket
turn as on a Run: section 4 shows gtmworks's own plugin's rule and hook on a socket turn.

## 14. A session from another app (#1498)

Run on 2026-12-05 on the same pinned image. Hermes Desktop's import (`apps/desktop/src/app/session-import`) drives
`tui_gateway/methods_session_foreign.py` (`hermes_cli/foreign_sessions_browser.py`, `hermes_cli/foreign_sessions.py`).

**It reads the logs on the Engine's own disk, never the client's.** `session.foreign.list` walks the home folder of the
process that serves the socket, the dashboard (`HOME=/opt/data` in the pinned image): Claude Code's
`~/.claude/projects/*/*.jsonl` and Codex's `~/.codex/sessions/**/rollout-*.jsonl` (or `CLAUDE_CONFIG_DIR`/`CODEX_HOME`,
which an install sets for neither). A request names no path: the list hands out a handle, `sha256("<source>:<path>")`,
and `session.foreign.preview` and `session.foreign.import` take only that. Desktop runs beside its backend, so the
person's own logs are there; a browser of gtmworks is on another machine, and no method takes a file's bytes.

**So the person uploads the file, and the Engine imports it.** The Engine's own files route writes a file under its
managed root, which is that same home (`/api/files/upload`, `/opt/data` locked): put in a folder of its own under
`.claude/projects/` or `.codex/sessions/`, the file is listed, and imported by its handle with the Engine's own parser.
Nothing of Hermes is changed and gtmworks parses nothing.

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| List | `session.foreign.list {source?, offset?, limit?}` | `{sessions, next_offset, host, unreadable}`; each row `{id, source, label, title, cwd, mtime, turn_count, excerpt}`. Empty on a fresh Engine. |
| Put the file | `POST /api/files/upload {path: ".claude/projects/<folder>/<file>.jsonl", data_url, overwrite: false}` on the management listener | `{ok, entry, path}`: `path` is the file's absolute path on the Engine, under the dashboard's home. Read in code: the decoded file may be up to 100 MiB (`web_routers/files.py` `_decode_data_url`, `_MANAGED_FILE_MAX_BYTES`), so the importer's 32 MB is the limit a person meets. |
| Preview | `session.foreign.preview {id, profile}` | `{messages, total, truncated, already_imported, cwd}`: the last 40 turns. |
| Import | `session.foreign.import {id, profile}` | `{session_id, already_imported}`: a stored session of the profile, `source: claude-code` or `codex-cli`, titled from the log. Its messages read with the session routes as any other's: the person's words and the assistant's, a tool call written as `[ran tool: <name>]`, tool answers and thinking left out. Without `profile` it goes to the default profile. |
| Continue | `session.resume {session_id, profile}`, then `prompt.submit` | The turn runs on the imported history. **A Run on it is refused**, `409 permission_denied`, as on a session the socket made. |
| Again | the same file, or the same Claude Code or Codex session (its own id) from another file, into the same profile | `already_imported: true` and the first import's session. Into another profile: a new session. |
| Not a session | a Codex log where Claude Code logs go, plain text, an empty file | error `-32602` "This session has no readable conversation messages". A log over 32 MB: "This log exceeds the 32 MB preview and import limit" (read in code). A handle of no file: "Session no longer available. Refresh the list and try again". |
| Tidy up | `DELETE /api/files {path: <folder>, recursive: true}` | 200; the imported session stays. |

What this means for gtmworks: a session is imported only into a Conversation whose Turns run on the socket. The Engine
keeps one import of a foreign session per profile, so a second person bringing the same session to the same Agent is
given the first one's session: gtmworks, which knows whose each session is, refuses it to them.

## 15. A rate limit's reset (#1493)

Run on 2026-12-05, with the whole probe again (sections 1 to 9 printed the lines of section 4 as before, line 4.10 with
the plugin's newer words). The fake model's `LIMIT <seconds>` line refuses every model call of the message 429, the
provider's rate limit, until that long after its first call, with the reset in the body as OpenAI-style providers name it
(`error.resets_at`, epoch seconds).

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| The limit | a turn whose every model call is refused 429, the reset 60 s ahead | The Engine waits and tries again itself first (its `status.update` lines: "Rate limited. Resets in ~1m. Waiting 2.8s (attempt 2/3)…"), three tries in all, then ends the turn: `message.complete {status: "error", text, error, recoverable: true, persisted_turn: {user_row_id, …}, error_surface: {layer: "provider", code: "rate_limit", retryable: true, provider, model, provider_label, resets_at}}`, `resets_at` in epoch seconds, still ahead. It waits out a `Retry-After` of up to 600 s by itself (`agent/retry_utils.py` `RETRY_AFTER_CAP_S`); only a limit it does not wait out ends the turn. Read in code. |
| The record | the stored messages and `session.history` | The person's row and an assistant row `display_kind: failed_turn`, "Your request was not processed. …", whose `display_metadata.error_surface` keeps the same code and `resets_at`. |
| Retry at the reset | after the reset, `prompt.submit {session_id, text: the same words, truncate_before_row_id: the person's row, confirm_truncate: true}` | `{status: "streaming", survivor_user_row_ids, user_row_id}`; the turn runs and answers. The session no longer holds the failed try: `user, assistant, user, assistant`. |
| The session's first message | the same | Error `4028`, "truncation would erase the entire session transcript; resubmit with confirm_empty_truncate=true if this is intended". With `confirm_empty_truncate: true` as well it runs, and the session holds `user, assistant`. |
| Cut twice | the same row again | Error `4018`, "target user message is no longer in session history". |

**The retry is the client's, not the Engine's.** The pinned Engine schedules no retry: it names the reset and stops.
Hermes Desktop's chat (`apps/desktop/src/components/assistant-ui/thread/assistant-message.tsx`, `ScheduledRetryAction`,
read in the image, not run) offers "Retry at HH:mm" under such an error; pressed, it shows "Retrying at HH:mm — in 12m 03s"
with Cancel, and at the reset it calls the same reload as its Retry button, the `prompt.submit` with
`truncate_before_row_id` above (`apps/desktop/src/app/session/hooks/use-prompt-actions`, `runReload`). Its Cancel drops
the timer: nothing goes on the wire. It does not retry a reset more than a timer's limit away (2^31 ms), nor once a newer
message, a manual Retry or a running turn makes it no longer the last.

## 18. Attachments (#1494)

Run on 2026-12-05, as Hermes Desktop attaches a person's files to a chat
(`apps/desktop/src/app/session/hooks/use-prompt-actions/index.ts`, `submit.ts`,
`apps/desktop/src/app/chat/composer/large-paste.ts`, `hooks/use-composer-url-dialog.ts`). Each call takes the live
`session_id`; what the model was then asked is read from the fake model's own record.

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| An image | `image.attach_bytes {session_id, content_base64, filename}` | `{attached: true, path, count, remainder, text, bytes, name, width, height, token_estimate}`. The image is written under the profile's `images/` and staged for the session's next message; `prompt.submit` takes it, a queued send included (`session_auto_continue.py` claims the staged images at the send). The fake model is not one the Engine reads pictures with, so its call holds a note naming the image and its path for the `vision_analyze` tool; the turn after holds nothing of it. Past 25 MB: error `4018` "image too large (… bytes; cap is 25 MB)". |
| An image taken back | `image.detach {session_id, path}` | `{detached: true, count: 0}` (line 18.19): the next turn carries no image. gtmworks takes back the images it staged for a message that is then not sent. |
| A path not staged | `image.detach {session_id, path}` of a path the session does not hold | `{detached: false, count}`, the images still staged (line 18.20, run on 2026-12-07; the method only filters the session's list). Before the next submit of a session that may hold an image staged with no path known, gtmworks lets go of every image it can name and reads from this count that none stays but the submit's own (#1761). |
| A PDF | `pdf.attach {session_id, content_base64, filename}` | Error `5028`: "pdftoppm not installed (poppler-utils package required)". **The pinned image cannot render a PDF's pages.** A PDF goes as any other file (next row), and the Agent reads it with its tools: the image holds `pypdf`. |
| Any other file | `file.attach {session_id, name, data_url}` | `{attached: true, name, path, ref_path, ref_text, uploaded: true}`. The file is written under the session's `attachments/`; `ref_text` is `@file:<ref_path>`. Put at the head of the next `prompt.submit`'s text, a line each and a blank line before the words, as the Desktop puts it: a CSV's and a text file's words are inlined into the model's call; a PDF, an Excel workbook and a Word document are named with where they are on disk ("binary file, not inlined as text … Use your tools to work with it"), and the image holds `openpyxl`, `python-docx` and `pypdf` for reading them. The Engine copies a data URL of up to 256 MB. |
| A large paste | the same, `name: pasted_content_<stamp>_<tag>.txt` | As a text file: its words are inlined. The Desktop names a paste over 3,000 characters this way and draws it as "Pasted content". |
| A link | `@url:<link>` at the head of the text | The Engine fetches the page with its own web tool when the turn runs (`agent/context_references.py`, `tools/web_tools.py web_extract_tool`) and puts its words in the model's call. On this stack, which has no route out, it put "--- Context Warnings --- - @url:<link>: no content extracted" there instead. |
| The record | `GET /api/sessions/<id>/messages` | A person's row keeps its text as sent, each `@file:` and `@url:` line included, and each image as an `@image:<path>` line after the words (`tui_gateway/session_history.py`). |
| The record, on a model that reads images itself (#5653) | the same | Not run by the probe, whose fake model reads none: read in the pinned Engine's code (`_persist_turn_message`; `session_rules/turns.py` `_durable_content`, `_image_marker`) and seen in the rows of two live installs. The `@image:` lines are followed by one `[screenshot]` line for each image (`[screenshot detail=high]` where the image was sent with a detail). The Engine's own display takes them off (`_strip_trailing_screenshot_placeholders`); its `/messages` route does not. |
| The same request, restated as the session was summed up (#5653) | the same | Seen the same way: the words, a blank line, one `[Image attached at: <path>]` line for each image, then one `[image]` line for each. |

So gtmworks sends each file once, with the message, and keeps no copy: the Engine holds it with the session.

# 2. Read in code, not run

- **The steer's other half.** `session.redirect` is in the pinned Engine and in its Desktop. It cancels only the model's
  current call (`agent/interrupt_control.py`).
- **A sudo, a secret.** They come as requests like `approval`. `request.answer` answers them. Not run.
- **"Always".** It is offered (`allow_permanent`). It was not run, for the reason in `plugin-approval.md`, A6.
- **An approval with no socket attached at all.** Not run, and not settled by reading. `tui_gateway/server.py`
  withdraws a request that the attached client cannot answer, as in question 4's last row. A session whose socket has
  gone may instead keep the request in `session.events.since`'s `open_requests` until a socket attaches or the
  approval's time limit ends. Either way, the tool does not run without a person's answer.
- **Marking a socket session as an Administrator's.** It is the stored id (section 4). Not run.
- **After a restart (#1486), read in the pinned Engine's code, not run by the probe.** `gateway.ready` names the process's
  `replay_epoch` (`tui_gateway/entry.py`, `event_replay.py`): a new one after the Engine restarts, when every live session
  and its numbering is gone. `session.active_list` lists the process's live sessions, each with its stored id
  (`session_key`) and `status` `working`, `waiting`, `starting` or `idle` (`session_registry.py`). A request whose session
  has no client attached waits in `open_requests` for the client's return (`session_transports.py`), and one the Engine
  stops waiting on is cancelled on the wire, `request.cancel {id, method, reason}` (`server_requests.py`); line 4.16
  records a stop's. A cold
  `session.resume` of a session whose turn the process's death cut runs that turn again, with a note naming it, when
  the cut is fresh (`desktop.auto_continue`, on, 15 minutes; `session_auto_continue.py`), and answers `auto_continue`.
  The fake Engine speaks these as read (`tests/fake-hermes-socket.mjs`); a probe run at the next pin bump should record them.

# 3. The answer for Omar

**What a private Conversation would gain on the socket.** Everything Hermes Desktop does in a chat, on the pinned Engine,
with the key gtmworks already has:

- live text and Steps as they happen;
- Stop, and a steer that lands mid-turn;
- a model for this Conversation only, kept until changed, and a reasoning effort, kept until the Engine restarts;
- approvals answered from the page, with "for the rest of this Conversation" offered;
- the slash commands and the Agent's Skills in the box, a new Skill at once;
- the Conversation's usage and context;
- a page that drops and comes back without losing a word.

These are the first link of the ten groups of the inventory the ticket names (105 of its 289 things).

**What gtmworks would have to rebuild.**

- **Who holds the turn.** A socket turn's live events and its approvals go to a socket attached at that moment. If gtmworks
  holds none, nobody sees the Steps, and no approval is answered, so its tool does not run. So a gtmworks process has
  to hold one socket per Engine for as long as any Conversation turn runs. It replays what it missed with `session.events.since`, and passes events
  and approvals on to the person's page, as it does for the Screen's stream. Today the worker follows a Run, and a page
  reads the Run.
- **The record of the Conversation as people saw it.** Nothing to rebuild. A socket turn is stored in the same session
  store and reads back through the same route.
- **The permission gate.** Nothing to rebuild on the Engine's side: the plugin's rule and hooks apply to a socket turn
  as to a Run (question 4). gtmworks's own side changes: a person's choice reaches the Engine by `approval.respond`, not
  by the Run's approval route. The Administrator mark is set on the session's stored id.
- **The keys.** Nothing new. The socket takes the Engine key that gtmworks already holds for the management listener.
- **ADR 0009's engine contract.** A Conversation's turn would no longer be a Run. Its start, read, Steps, answer,
  permission and stop would be socket methods. A Conversation the socket made takes no Run afterwards.

**What breaks when Hermes changes the socket.** The socket is the wire of Hermes's own Desktop and terminal client, not a
published API:

- Its methods and events are generated from Hermes's code each release. The pinned Desktop speaks
  `desktop_contract: 8`, and v0.23.5 already added four methods.
- An unknown parameter key is refused (`4000`), so a renamed field fails loudly, not silently.
- Its rules have moved inside one release line: who may answer an approval, how a steer lands, when a model change
  waits for the turn.

Each Engine pin bump would need this probe run again, as the other probes are. The Run API has changed less, but it
carries none of the above.

**Recommendation: the second route. Keep the Run API for a private Conversation's turns, and use the socket now only
for what needs no turn of its own: the commands and Skills list in the box (`commands.catalog`, `complete.slash`) and
the usage and context read-outs (`session.usage`, `session.context_breakdown`).** These work beside Runs today, on the
path the Screen already opens, with no change to how a Conversation runs.

The rest of that route, Runs for the turns and the socket for the extras on the same session, does not work on the
pinned Engine. A Run's turn cannot be stopped or steered from the socket, and a model set on the socket is not the next
Run's (section 7). So Stop, steer, a model of the Conversation's own, approvals "for this Conversation" and live Steps
come only with the first route: the Conversation's turns themselves on the socket. That is a larger change, with a
long-lived socket holder in gtmworks and the bigger break at each Engine update. It is worth its own decision, taken
group by group, starting with Stop and live Steps. Staying as today gains nothing.

**The recommended route changes no repo ADR.** Its reads go over the one transport of
[ADR 0031](../adr/0031-one-way-to-the-engine-and-one-run-lifecycle.md), where `engineSocket` already is. Hermes still keeps
the record, and gtmworks still decides what a person's page may reach, as
[ADR 0033](../adr/0033-an-interface-and-a-gatekeeper-over-hermes.md) says. A Conversation's turn stays a Run under
[ADR 0009](../adr/0009-conversations-run-on-engines-behind-one-engine-contract.md).

The first route, if Omar takes it, would change:

- **[ADR 0009](../adr/0009-conversations-run-on-engines-behind-one-engine-contract.md)**: a Conversation's turn is no
  longer a Run. The contract's start, read, Steps, answer, permission and stop become socket methods, and a Conversation
  the socket made takes no Run.
- **[ADR 0031](../adr/0031-one-way-to-the-engine-and-one-run-lifecycle.md)**: item 3, "the worker alone follows and closes",
  becomes "a gtmworks process holds the Engine's socket and follows the turn". The one transport stays.
- **[ADR 0060, the Screen's live stream](../adr/0060-gtmworks-carries-the-screens-live-stream-on-its-own-web-server.md)**
  and **[ADR 0030](../adr/0030-a-screen-never-waits-on-the-engine.md)**: a Conversation's live stream is carried like the
  Screen's, on gtmworks's own web server, and a page draws it without waiting on the Engine.
- **[ADR 0033](../adr/0033-an-interface-and-a-gatekeeper-over-hermes.md)**: its gatekeeping adds the socket. gtmworks lets
  a person's page reach only the socket methods that person may use.

[ADR 0006](../adr/0006-agent-identities-company-grants-and-card-scoped-runs.md) and
[ADR 0008](../adr/0008-gtmworks-connects-to-hermes-with-encrypted-profile-keys.md) do not change under either route: an
Agent still never approves, publishes or spends. Only the way a person's choice reaches the Engine changes, from the Run's
approval route to `approval.respond`.

# 4. The run

The lines below are the run on Hermes v1.1.0, of 2026-12-24 (#4864); what the paragraphs above and beside them say of an
older run was measured on the release of its day. Before it they were the run of #1490, which added lines 5.6 to 5.13 (the whole commands catalogue and a Skill run on the
socket) to the probe of #1462, whose two runs printed the same answers; this run left no container, volume or network
behind. Section 15 and line 4.10 are the run of 2026-12-05 (#1493). Section 18 (#1494) is from another run that day,
in which sections 1 to 9 printed the same lines but 4.10. Lines 4.12 to 4.16 are the run of 2026-12-08 (#1665): a
question of three parts answered part by part, one skipped with `null`, and an approval withdrawn by a stop. The tables
above give the parameters the probe sent and the shape of each answer.

```

engine image: nousresearch/hermes-agent:v1.1.0 (nousresearch/hermes-agent@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e)
engine nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e
--- 1. a turn, start to end
1.1 a socket with no token: refused
1.1 a socket with a wrong token: refused
1.2 gtmworks's engineSocket with the Engine key (token=) opens: yes, first frame gateway.ready
1.3 client.capabilities {server_requests:true} answers the requests the Engine may send: approval, clarify, device.authorize, device.cancel, device.exec, device.release, display.install.sudo, plugin.request, preview.act, preview.read, secret, setup_beat, sudo, terminal.read, theme.apply, theme.pick, tour, vault.code, vault.save_login, vault.unlock_prompt, window.read
1.4 session.create {profile} answers: session_id, stored_session_id, message_count, messages, info; info.profile_name chat, info.model fake-model
1.5 prompt.submit {session_id, text} answers: {"status":"streaming","user_row_id":"number"}
1.6 the turn's own events (session_id set), by name, besides session.usage: message.complete, message.delta, message.start, session.info, session.title, thinking.delta, tool.complete, tool.generating, tool.start
1.6 the order: session.info first, then message.start; message.complete comes after every message.delta and tool event: true
1.7 events with no session arrive on the same socket: yes, sessions.changed among them
1.8 tool.complete carries: name skills_list, args, result (the tool's own answer, parsed)
1.9 message.complete carries: text "Hi from the socket.", usage with 17 fields
1.10 every event of the turn carries a seq: yes
--- 2. stop and steer
2.1 session.steer during a turn that calls a tool answers: {"status":"queued"}
2.2 the turn ends with: "steered"
2.3 the session holds afterwards: user, assistant, tool, user(steer), assistant
2.4 session.steer during a turn with no tool call: queued; the turn ends "answered first"; the session holds user "<marker> DELAY 4 REPLY answered first", assistant "answered first", user "A steer with no tool to follow. REPLY steered late", assistant "steered late"
2.5 session.interrupt during a held turn answers: {"status":"interrupted"}; message.complete text ""
2.6 the next turn after a stop: "after the stop"; the session holds user "<marker> DELAY 30 REPLY never seen", assistant(failed_turn) "Your request was not processed. Send it again if you still w", user "<marker> REPLY after the stop", assistant "after the stop"
--- 3. a model of the session's own
3.1 config.set {session_id, key: model, value: fake-model-b} answers: {"value":"fake-model-b","scope":"session","warning":"a warning that the model is not in the endpoint's listing"}
3.2 config.set {session_id, key: reasoning, value: high} answers: {"key":"reasoning","value":"high"}
3.3 the next turn of each session: A: the fake model was asked for fake-model-b, session.usage fake-model-b, the stored row fake-model-b; reasoning in session.info high, in the stored row high; B: the fake model was asked for fake-model, session.usage fake-model, the stored row fake-model; reasoning in session.info none, in the stored row none; the profile's model fake-model
3.4 the model's view of A after the change holds a note: "[System: The active model for this chat has changed to <model> via provider custom. From this point …"
3.5 after the socket closed and session.resume {session_id: stored id}, the next turn runs on: A fake-model-b, B fake-model
3.6 after the Engine restarted, session.resume answers: A info.model fake-model-b, reasoning none; B info.model fake-model, reasoning none
3.7 after the Engine restarted, the next turn runs on: A fake-model-b (reasoning in session.info none, in the stored row high), B fake-model (reasoning in session.info none, in the stored row none); the profile's model fake-model
3.8 a new session of the profile starts on: fake-model
3.9 config.set of model with no session answers: error 4001: config.set model requires a live session; to change the profile default run /setup, or use
--- 4. an approval
4.1 a turn that needs an approval is announced as: the Engine's request "approval" to the client, params allow_permanent, allow_session, choices, command, description, effect, pattern_key, pattern_keys, request_id, session_id, timeout_s, why; choices once, session, always, deny; timeout_s 300
4.2 once (the reply to the request): {"ran": true, "note": "socket", "session_id": "<id>"}
4.2 the session id the plugin's tool was given is the stored one: true
4.3 approval.pending while it waits answers: ["allow_permanent/allow_session/command/description/effect/pattern_key/pattern_keys/request_id/timeout_s/why"]
4.4 deny (approval.respond {session_id, request_id, choice: deny}): {"error": "BLOCKED: Action denied by user. The user has NOT consented to this action. Do NOT retry it, do NOT rephrase it, and do NOT attemp
4.5 allow for the rest of the session (choice: session): {"ran": true, "note": "socket", "session_id": "<id>"}
4.6 the next call in the same session: asked again (the probe plugin's hook gives each call a new rule key)
4.7 a socket that never sent client.capabilities: 0 requests reached it; the tool answered {"error": "BLOCKED: Action approval was withdrawn before the user answered (the attached client cannot answer approval requests (update the 
4.8 gtmworks's rule in the socket turn's system prompt: ## Plugin Context: gtmworks-chat | ## Plugin Context: gtmworks-rule | ## Publishing and spending | ## Doing the work | ## Connecting an app
4.9 the same in a Run of the same profile: the same headings
4.10 manage_connections authorize, unmarked, on the socket: {"error": "gtmworks has no App called probe. The Apps it can connect: Ahrefs, Airtable, Algolia, AllTrails, Amplitude, Apollo, Asana, Atlass
4.11 the same in a Run: the same refusal
4.12 a question of three parts is asked as: one request "clarify", params questions, session_id; parts q0 {choices, multi_select, qid, question}, q1 {choices, multi_select, qid, question}, q2 {choices, multi_select, qid, question}
4.13 clarify.lock per part, the second with null, answers: {"status":"ok","remaining":["q1","q2"]}, {"status":"ok","remaining":["q2"]}, {"status":"ok","remaining":[]}
4.14 the stored tool result: {"outcome":"submitted","responses":[{"status":"answered","user_response":"LinkedIn"},{"status":"skipped","user_response":null},{"status":"answered","user_response":"Keep it short"}]}
4.15 clarify.lock after the question settled answers: {"status":"expired"}
4.16 an approval waiting when its Turn is stopped ends with: request.cancel {id, method, reason} reason interrupted
--- 5. the commands list
5.1 commands.catalog answers: pairs, sub, canon, commands, categories, skills, skill_count, warning, plugin_discovery_error, plugin_commands, plugin_busy_commands, retired; 125 pairs, skill_count 39
5.2 complete.slash {text: "/"} answers: 100 items by kind {"command":100}
5.3 slash.exec {command: /help} answers: output; the output lists the commands
5.4 a Skill added on the management listener, with no restart: commands.catalog does not list it (skill_count 39); complete.slash "/probe-socket" gives /probe-socket-skill (skill)
5.4a behind that answer, the same socket hears: skills.changed, session_id "", payload {}, within 5 s; the next commands.catalog lists it
5.5 slash.exec of the Skill answers: error 4018: skill command: use command.dispatch for /probe-socket-skill
5.6 the catalogue's built-in commands, kept in commands.json: 86 in 6 categories, 16 aliases; with no Role in lib/engine-commands.mjs: none
5.7 command.dispatch {name: the Skill, arg} answers: type, message, name, display; type skill; display /probe-socket-skill on this request <marker>; the message holds the Skill's words: true, the request: true
5.8 prompt.submit of that message runs a turn: submit status, user_row_id; reply fake reply; the model was asked with the Skill's words: true
5.9 its stored message, as GET /api/sessions/<id>/messages gives it: fields absorbed_message_uids, active, api_content, codex_message_items, codex_reasoning_items, compacted, content, display_kind, display_metadata, effect_disposition, finish_reason, id, message_uid, observed, platform_message_id, reasoning, reasoning_content, reasoning_details, role, session_id, timestamp, token_count, tool_call_id, tool_call_uid, tool_call_uids, tool_calls, tool_name; content the Skill's whole message; starts [IMPORTANT: The user has invoked the "probe-socket-skill" sk
5.10 the same message in session.history: text /probe-socket-skill on this request <marker>
5.11 command.dispatch of a built-in (/help) answers: error 4018: not a quick/plugin/bundle/skill command: help
5.12 slash.exec {command: /plan a launch week} answers: type, message; type send
5.13 slash.exec {command: /whoami} answers: output; You: cli (local terminal) User: hermes Tier: unrestricted Slash commands: all available
--- 6. read-outs
6.1 session.usage answers: model, input, output, reasoning, prompt, completion, total, calls, context_used, context_max, context_percent, context_source, context_estimated, compressions, avg_latency_s, avg_tps, active_subagents, nous_route
6.2 session.context_breakdown answers: categories, estimated_total, context_max, context_percent, context_used, context_source, context_estimated, model, prompt_cache, context_files; categories system_prompt, tool_definitions, subagent_definitions, conversation; context files SOUL.md
6.3 session.history answers: count, messages; a message has role, text, timestamp, row_id, display_metadata
--- 7. the record gtmworks keeps
7.1 a socket session's stored row: id is session.create's stored_session_id: true; source tui
7.2 GET /api/sessions/<id>/messages?profile= gives its turn as: user, assistant, tool skills_list, assistant
7.3 the profile's session list holds it: yes
7.4 POST /p/<profile>/v1/runs with a socket session's id, its socket open: 409 permission_denied
7.5 the same after the socket closed: 409 permission_denied
7.6 session.resume of a session a Run made, then prompt.submit: "by the socket"; the session holds user "the Run API", assistant "the Run API", session_meta "", user "by the socket", assistant "by the socket"
7.7 then a Run on it again, the socket open: 202
7.8 config.set of model on the socket, then a Run of the same session: 202, the Run completed, the fake model was asked for fake-model; the stored row's model fake-model
7.9 session.interrupt on the socket while a Run of the same session is held: {"status":"interrupted"}; within 8 s the Run reads running
--- 8. a dropped socket
8.1 session.resume after the drop, mid-turn: the same live session id: true; info.running true
8.2 session.events.since {session_id, last_seen} after the turn ended: events, latest_seq, truncated, count, epoch, open_requests; truncated false; the missed events, by name, message.complete, message.delta, session.info, session.title, thinking.delta
8.3 the missed message.complete holds: "after the drop"; the stored reply "after the drop"
8.4 four sessions on one socket, a turn in each at once: "session 0", "session 1", "session 2", "session 3"
8.5 sixteen sockets opened at once: 16 got gateway.ready
--- 9. what the pinned Engine lacks
9.1 session.model: error -32601 unknown method: session.model — not available on this Hermes backend
9.1 session.rewind: error -32601 unknown method: session.rewind — not available on this Hermes backend
9.2 the socket's method table in the pinned Engine holds (read in its own table): 275 methods
9.3 the methods this probe called, each answered: approval.pending, approval.respond, clarify.lock, client.capabilities, command.dispatch, commands.catalog, complete.slash, config.set, prompt.submit, session.context_breakdown, session.create, session.events.since, session.history, session.interrupt, session.resume, session.steer, session.usage, slash.exec
--- 10. voice
10.1 voice.toggle {action: status} answers: audio_available, available, details, enabled, record_key, stt_available, tts; enabled false, available false, audio_available true, stt_available true
10.2 voice.record {action: start} with voice mode off: error 4015: voice mode is off — enable with /voice on
10.3 voice.toggle {action: on} answers: enabled, record_key, stop_hint, tts; stop_hint "Say "stop" to end the voice chat."
10.4 then voice.record {action: start}, on the Engine's own microphone: error 5025: Failed to open audio input stream: Error querying device -1. Check that a microphone is connected and accessible.
10.5 voice.tts {text}, on the Engine's own speaker: {"status":"speaking"}
10.6 voice events that reached the socket: none
10.7 the profile's voice options as the Engine reads them: voice_chat_mode "chained", silence_duration 3, thinking_sound true, barge_in true, stop_phrases ["stop"], max_recording_seconds 120
10.8 GET /api/audio/voice-live/status, nothing set: 200 mode chained, available false, model , keys auto_candidates, available, engines, greeting, mode, model, ok, reason, selected, voice
10.9 POST /api/audio/voice-live/session with no OpenAI key: 503 GPT-Live needs a credential: Sign in to a paid Nous account (hermes auth add nous), sign in with ChatGPT, or add an OpenAI API key (hermes a
10.10 the same status after voice.voice_chat_mode gpt-live, still no key: 200 mode gpt-live, available false, model gpt-live-1.1, keys auth, auto_candidates, available, credentials, engines, greeting, mode, model, nous_login, ok, reason, selected, source, voice
10.11 the same status with the profile's own OPENAI_API_KEY: 200 mode gpt-live, available true, model gpt-live-1.1, keys auth, auto_candidates, available, credentials, engines, greeting, mode, model, nous_login, ok, reason, selected, source, voice
10.12 POST /api/audio/voice-live/session, the OpenAI address the fake model's: 502 GPT-Live session creation failed (404):
10.13 the same status after voice.voice_chat_mode chained: 200 mode chained, available false, model , keys auto_candidates, available, engines, greeting, mode, model, ok, reason, selected, voice
10.14 POST /api/audio/transcribe, no speech-to-text provider: 400 Local transcription failed: Unable to download faster-whisper model 'base': Got: ConnectError: [Errno -3] Temporary failure in name resoluti
10.15 POST /api/audio/speak: 400 TTS chunk 1 failed (edge): TTS generation failed (edge): Cannot connect to host speech.platform.bing.com:443 ssl:<truststore._api.SSLContext
--- 11. a branch
11.1 the parent's rows, as the messages route gives them: user, assistant(no words), tool(no words), assistant, user, assistant, user, assistant
11.2 session.branch {session_id, count, name, idempotency_key} answers: session_id, stored_session_id, title, parent, message_count, info, messages; parent is the parent's stored id: true; title "Probe · branch"; message_count 4 (count 4)
11.3 the branch's stored messages: user "first reply", assistant "first reply", user "second reply", assistant "second reply"; the last is the reply branched from: true
11.4 each carried message keeps the parent's: message_uid: true; timestamp: true
11.5 the branch's stored row: parent_session_id is the parent's: true; source tui; title "Probe · branch"; started after its last carried message: true
11.6 the profile's session list holds it: yes; its row names parent_session_id: true; started_at: number
11.7 the same branch asked again with its key: the same session: true
11.8 a turn in the branch: "only in the branch"; the parent's rows are as before: true
11.9 session.resume of the branch's stored id on another socket, then prompt.submit: "the branch again"
11.10 session.branch of a session with no message: error 4008: nothing to branch — send a message first
--- 12. wake word
12.1 wake.status {surface: gui, client_capture: true}, the launch profile as the install makes it: available true, enabled false, listening false, capture client, phrase "hey hermes", provider openwakeword, frames 1280 at 16000 Hz, hint "Wake-word input device could not be resolved: Error querying device -1"
12.2 wake.start {surface: gui, client_capture: true, persist: true}: {"started":true,"phrase":"hey hermes","provider":"openwakeword","owner_surface":"gui","capture":"client","enabled_persisted":true,"unheard":[],"sample_rate":16000,"frame_length":1280}
12.3 wake.status with {profile} named, the Agent's profile holding speech-to-text: available true, enabled false, listening true, capture client, phrase "hey hermes", provider openwakeword, frames 1280 at 16000 Hz, hint ""
12.4 wake.feed with no listener armed: {"fed":true,"reason":null}
12.5 wake.stop with no listener armed: {"stopped":true,"reason":null,"disabled_persisted":false}
12.6 wake.status once the launch profile holds speech-to-text, the Engine still running: available true, enabled true, listening false, capture client, phrase "hey hermes", provider openwakeword, frames 1280 at 16000 Hz, hint "Wake-word input device could not be resolved: Error querying device -1"
12.7 wake.status after the Engine restarted: available true, enabled true, listening false, capture client, phrase "hey hermes", provider openwakeword, frames 1280 at 16000 Hz, hint "Wake-word input device could not be resolved: Error querying device -1"
12.8 wake.start {persist: true} again, no route out for its first-use install: {"started":true,"phrase":"hey hermes","provider":"openwakeword","owner_surface":"gui","capture":"client","enabled_persisted":false,"unheard":[],"sample_rate":16000,"frame_length":1280}
12.9 the launch profile's wake_word.enabled after the gesture: true
12.10 wake.start from a second socket while the first listens: {"started":false,"reason":"owned","owner_surface":"gui"}
12.11 wake.feed of 80 ms of silence from the owner: {"fed":true,"reason":null}
12.12 wake.stop from the owner: {"stopped":true,"reason":null,"disabled_persisted":false}
--- 13. what a plugin adds around the box
13.1 plugins.list answers: plugins; each row enabled, name, version
13.2 plugins.manage {action: list} answers: bundled_count, plugins, user_count; each row catalog_default, description, has_desktop_half, install_dir, key, name, portable, servers, settings_schema, source, status, tools, version
13.3 GET /api/desktop-plugins/root on the management listener: 404
--- 14. a session from another app
14.1 session.foreign.list answers: sessions, next_offset, host, unreadable; 0 sessions on a fresh Engine
14.2 where the dashboard looks for them: its HOME: /opt/data, ~/.claude/projects/*/*.jsonl and $CODEX_HOME/sessions/**/rollout-*.jsonl
14.3 /api/files/upload {path: ".claude/projects/<folder>/<file>.jsonl", data_url} answers: ok true; the file is under the dashboard's HOME: true
14.4 session.foreign.list then lists it, by sha256("<source>:<path>"): id, source, label, title, cwd, mtime, turn_count, excerpt; source claude, title "Pricing page review", turn_count 2
14.5 session.foreign.preview {id, profile} answers: messages, total, truncated, already_imported, cwd; user "Review the pricing page copy", assistant "Here is my review. [ran tool: Read] Shorten the headline."
14.6 session.foreign.import {id, profile} answers: session_id, already_imported; already_imported false
14.7 the imported session, read with the session routes: source claude-code, title "Pricing page review", in the profile's list true; its messages user "Review the pricing page copy", assistant "Here is my review. [ran tool: Read] Shorten the headline."
14.8 session.resume of it, then prompt.submit: "continued here"; the session holds user, assistant, user, assistant
14.9 a Run on the imported session: 409 permission_denied
14.10 the same file imported again: already_imported true, the same session: true
14.11 the same Claude Code session (its own sessionId) from another file, into the same profile: already_imported true, the same session: true
14.12 the same file into another profile: already_imported false, another session: true
14.13 a Codex log under $CODEX_HOME/sessions/<folder>/rollout-<name>.jsonl, imported: already_imported false; source codex-cli; its messages user "Draft a launch email", assistant "[ran tool: shell] Subject: We are live"
14.14 files that are not a session: a Codex log put where Claude Code logs go: error -32602 This session has no readable conversation messages; plain text: error -32602 This session has no readable conversation messages; an empty file: error -32602 This session has no readable conversation messages
14.15 a handle of no file: error -32602 Session no longer available. Refresh the list and try again
14.16 the uploaded folder removed (DELETE /api/files {path, recursive}): 200; the imported session stays: true
--- 15. a rate limit's reset
15.1 a turn whose model calls are all refused 429 with a reset ahead ends with message.complete: status error; error_surface layer, code, retryable, provider, model, provider_label, resets_at; code rate_limit, retryable true; resets_at in epoch seconds, ahead of the end: true; the same for the session's first message: error rate_limit
15.2 before it ends, the Engine itself waits and tries again: 2 waits told by status.update; the last: "↻ Retry exhausted: provider retry wait (2 attempts, waited 7.2s)"; under a minute: true
15.3 the session holds afterwards: user, assistant, user, assistant(failed_turn); session.history's failed_turn row carries display_metadata.error_surface, code rate_limit, the same resets_at: true; persisted_turn.user_row_id is the person's row: true
15.4 after the reset, prompt.submit {text, truncate_before_row_id: the person's row, confirm_truncate: true} answers: status, survivor_user_row_ids, user_row_id, status streaming; the turn ends "after the reset"; the session holds user, assistant, user, assistant
15.5 the same on a session whose first message it is: error 4028: truncation would erase the entire session transcript; resubmit with confirm_empty_truncate=true if this is intended
15.5 with confirm_empty_truncate: true as well: status streaming; the turn ends "after the reset"; the session holds user, assistant
15.6 the same row cut a second time: error 4018: target user message is no longer in session history
--- 18. attachments
18.1 image.attach_bytes {session_id, content_base64, filename} answers: attached, path, count, remainder, text, bytes, name, width, height, token_estimate; attached true, count 1, text "[User attached image: upload_<name>.png"
18.2 the next turn's model call holds: 0 image part(s); its text starts "[The user attached an image: upload_<name>.png] [Examine it with the vision_analyze tool using image_url: /opt/data/profiles/chat/images/upl"
18.3 the turn after it holds: 0 image part(s), the note: false; an attachment goes with one turn only
18.4 pdf.attach {session_id, content_base64, filename} answers: error 5028: pdftoppm not installed (poppler-utils package required)
18.5 file.attach {session_id, name, data_url} of a PDF answers: attached, name, path, ref_path, ref_text, uploaded; attached true, uploaded true, name brief.pdf, ref_text "@file:<the path>", the path in the session's attachments/
18.6 the turn whose text starts with its ref_text gives the model: a note: "binary file, not inlined as text." and where it is on disk, for its tools
18.7 file.attach {session_id, name, data_url} of a CSV answers: attached, name, path, ref_path, ref_text, uploaded; attached true, uploaded true, name week1.csv, ref_text "@file:<the path>", the path in the session's attachments/
18.8 the turn whose text starts with its ref_text gives the model: its words, inlined
18.9 file.attach {session_id, name, data_url} of an Excel workbook answers: attached, name, path, ref_path, ref_text, uploaded; attached true, uploaded true, name week1.xlsx, ref_text "@file:<the path>", the path in the session's attachments/
18.10 the turn whose text starts with its ref_text gives the model: a note: "binary file, not inlined as text." and where it is on disk, for its tools
18.11 file.attach {session_id, name, data_url} of a Word document answers: attached, name, path, ref_path, ref_text, uploaded; attached true, uploaded true, name plan.docx, ref_text "@file:<the path>", the path in the session's attachments/
18.12 the turn whose text starts with its ref_text gives the model: a note: "binary file, not inlined as text." and where it is on disk, for its tools
18.13 file.attach {session_id, name, data_url} of a large paste, as a text file answers: attached, name, path, ref_path, ref_text, uploaded; attached true, uploaded true, name pasted_content.txt, ref_text "@file:<the path>", the path in the session's attachments/
18.14 the turn whose text starts with its ref_text gives the model: its words, inlined
18.15 the Python modules the Engine's image holds for reading such files: openpyxl,docx,pypdf
18.16 a turn whose text starts with "@url:<link>" gives the model: @url:<link> <marker> REPLY read the link --- Context Warnings --- - @url:<link>: Blocked: URL targets a private or internal network address
18.17 image.attach_bytes of 26 MB: error 4018: image too large (27263043 bytes; cap is 25 MB)
18.18 the stored row of the turn that carried the image: content text "<marker>\nREPLY seen the image\n@image:/opt/data/profiles/chat/images/upload_<name>.png"
18.19 image.detach {session_id, path} of a staged image answers: detached, count; detached true, count 0; the next turn holds 0 image part(s)
18.20 image.detach {session_id, path} of a path not staged, with one image staged: detached, count; detached false, count 1
```

A run on a rootless Docker host (`STACK_PUBLISH=1 STACK_INTERNAL=0`, #2010, 2026-12-09) printed the same lines but 12.7,
12.8 and 12.10 to 12.12: there the stack's network is not internal, so the Engine has a route out and installs its wake
detector at first use. 12.7's hint is "…PortAudio library not found"; 12.8 starts it
(`{"started":true,"phrase":"hey hermes","provider":"openwakeword","owner_surface":"gui","enabled_persisted":true,"capture":"client","sample_rate":16000,"frame_length":1280}`)
rather than error 5026; then 12.10 `{"started":false,"reason":"owned","owner_surface":"gui"}`, 12.11
`{"fed":true,"reason":null}` and 12.12 `{"stopped":true,"reason":null,"disabled_persisted":false}`. Every line of sections
1 to 11, 14 to 18 and the 13.x lines matched.

# 5. The load (#1473)

`sh docs/engine-probes/conversation-socket/load.sh` drives 1, then 4, then 8 Conversations at once through gtmworks's
own socket holder (`lib/engine/turns.mjs`) on one socket, against the pinned Engine. Each Turn calls `skills_list` and
the fake model holds its reply 8 s, so the Turns overlap. The measured process is the one listening on 9119, the
Engine's dashboard (`hermes dashboard`), where the socket's sessions run. Its CPU is its CPU time over the round as a
share of one core; its memory is its resident set, sampled every 250 ms. Run on 2026-12-05 on a 4-core host:

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
host: 4 cores; each Turn calls skills_list and its reply is held 8 s by the fake model
idle, before any Conversation: memory 204 MiB
1 at once: 19.9 s, every Turn done; CPU 18.6 % of one core over the round; memory 209 MiB before, 324 MiB at most, 312 MiB 10 s after
4 at once: 17.1 s, every Turn done; CPU 9.3 % of one core over the round; memory 312 MiB before, 320 MiB at most, 320 MiB 10 s after
8 at once: 19.3 s, every Turn done; CPU 23.0 % of one core over the round; memory 321 MiB before, 325 MiB at most, 325 MiB 10 s after
```

The first Turn costs the most: the dashboard loads the agent's code once (about 105 MiB, kept after). Each further
Conversation adds about 1 to 2 MiB, and 8 Turns at once use under a quarter of one core.

# 6. What a Turn feeds (#1485)

`sh docs/engine-probes/conversation-socket/feeds.sh` drives a profile's chat on the socket, as `probe.mjs` does, against
the pinned Engine. It reads what a Conversation's Turn feeds besides its reply. The fake model answers `429
insufficient_quota` for a model a turn's words name (`REFUSE <model>`, `engine-stack/fake-model.mjs`), as a provider
whose accounts ran out, and the profile's fallback chain is written as gtmworks writes it (`lib/engine/models.mjs`:
provider and model only). Two runs on 2026-12-05 printed the same answers and left no container, volume or network
behind:

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
--- 10.1 the model that served a Turn
10.1 after a Turn on the chosen model, the session.info after message.complete: running false, custom/fake-model
10.2 a Turn whose chosen model answers 429 insufficient_quota: the model calls: fake-model (refused), fake-model-b
10.3 its message.complete: status complete, text "moved"
10.4 its session.info events, in order (running, provider/model; the last after message.complete): true custom/fake-model; false custom/fake-model-b
10.5 the session's next Turn, nothing refused: its model calls, and the settled session.info: fake-model-b; custom/fake-model-b
--- 10.6 a delete while a Turn runs
10.6 DELETE /p/<profile>/api/sessions/<stored id> while the socket's Turn runs: 409 session_active_turn
10.7 the same DELETE once the Turn ended: 200 hermes.session.deleted
--- 10.8 the stored row's usage
10.8 the stored row of a socket session after a Turn of two model calls, its token fields: cache_read_tokens, cache_write_tokens, input_tokens, output_tokens, reasoning_tokens
10.9 input_tokens and output_tokens are counted (above 0): true, true
10.10 message.complete's usage input and output equal the stored row's: true, true
```

- **The model that served a Turn** is named by the `session.info` the Engine sends once the Turn settles, after
  `message.complete` (10.1, 10.4). A Turn the fallback chain moved ends `complete`, with the reply of the fallback
  model. Its settled `session.info` names that model, and the one sent as the Turn began names the chosen model.
  gtmworks's socket holder reads the settled one (`lib/engine/turns.mjs`, the `served` event) to log a Fallback move
  once, under the Turn's name, as it logs a Run's.
- **The session's next Turn stays on the fallback model** (10.5). It goes back to the chosen model only when the chosen
  model's cooldown ends. Read in code: `agent/agent_runtime_helpers.py`, `restore_primary_runtime` returns early while
  `_rate_limited_until` is ahead. So each Turn the fallback model serves logs its own one line.
- **A delete while a Turn runs** is refused, as for a Run (10.6; `session-delete.md`), and the session is deleted once
  the Turn ends (10.7).
- **Usage**: the stored row of a socket session counts its tokens as a Run's does (10.8 to 10.10). The usage under a
  reply reads that row.

`tests/fake-hermes-socket.mjs` speaks these lines: `fallbackFor` stands for the fallback chain's move, the stored row
counts each turn's tokens, and `tests/fake-hermes.mjs` refuses a delete under a socket Turn.

# 7. Projects (#1497)

`sh docs/engine-probes/conversation-socket/projects.sh` drives the Engine's own projects over the same socket, as Hermes
Desktop's projects sidebar does (`tui_gateway/methods_projects.py`, `methods_config.py` `projects.tree`,
`hermes_cli/projects_db.py`): a folder of an Agent's work folder made a project, renamed, coloured, set active, hidden
(`projects.archive`) and shown, a Conversation's session made in it, an idea asked of the model (`llm.oneshot`, the
Desktop's "Generate idea"), and the project deleted. No Work sandbox runs: the folder is named by the path the sandbox
gives it (`/work/<profile>/…`, `lib/engine/files.mjs`), and the probe's one Turn runs no command. Run on 2026-12-05:

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
1 projects.list before any: none
1 projects.create of a folder of the work folder: {"name":"spring-plan","color":"teal","archived":false,"primary_path":"/work/chat/tidewater/spring-plan","folders":["/work/chat/tidewater/spring-plan"]}
1 projects.get by its id: {"name":"spring-plan","color":"teal","archived":false,"primary_path":"/work/chat/tidewater/spring-plan","folders":["/work/chat/tidewater/spring-plan"]}
1 projects.list of the same profile: spring-plan
1 projects.list of another profile: none
1 projects.create of the same folder again: error 5063 folder already belongs to project 'spring-plan' (p_…); switch to it instead of creating a duplicate
1 projects.create with no name: error 5063 project name must not be empty
2 projects.update name: {"name":"Spring plan","color":"teal","archived":false,"primary_path":"/work/chat/tidewater/spring-plan","folders":["/work/chat/tidewater/spring-plan"]}
2 projects.update color: {"name":"Spring plan","color":"rose","archived":false,"primary_path":"/work/chat/tidewater/spring-plan","folders":["/work/chat/tidewater/spring-plan"]}
2 projects.update of no such project: error 5062 no such project
3 projects.set_active: true
3 projects.list active_id is it: true
3 projects.set_active with no id clears it: null
4 projects.archive: Spring plan (archived)
4 projects.archive restore: Spring plan
5 session.create with the folder: info.cwd: the folder
5 the stored session keeps the cwd: the folder
5 projects.tree: the project holds the session: true
5 projects.tree: scoped_session_ids holds it: true
5 session.create with no folder: info.cwd: "~"
5 projects.for_cwd of the folder: {"name":"Spring plan","color":"rose","archived":false,"primary_path":"/work/chat/tidewater/spring-plan","folders":["/work/chat/tidewater/spring-plan"]}
6 llm.oneshot answers text: true
6 llm.oneshot with nothing to say: error 4030 llm.oneshot requires a template or instructions/input
7 projects.delete: none
7 projects.get after delete: error 5062 no such project
7 the session still keeps the cwd: the folder
```

What it says for gtmworks:

- **The project is the Engine's, one store for each profile.** `projects.db` is a profile's own (another profile lists
  none), with one active pointer for the profile. gtmworks stores no project: its id, name, colour, folder and hidden
  mark are read back from `projects.list` each time.
- **The Engine checks no folder.** `projects.create` takes any path and refuses only a folder that is already a project's
  and an empty name; it never looks at the disk. So gtmworks builds the path itself, inside the Agent's own folder of
  the Work sandbox, from a relative path it checked (`workSegments`), and never passes a path a browser sent.
- **A Conversation works in the folder** when its session is made with `cwd` and `cwd_explicit: true`: the live session
  and the stored one keep it, after the project is deleted too. A named ssh profile's terminal starts in a session's
  explicit `cwd` (read in `tui_gateway/session_workdir.py` `_terminal_task_cwd_with_source`, not run: no sandbox here).
- **Which Conversations are a project's** is the Engine's own grouping: `projects.tree` lists, for each project not
  hidden, the stored ids of the sessions whose working folder is in it (`sessionIds`). A hidden project's sessions are
  not grouped (`build_tree` reads only projects not archived).
- **Deleting a project removes its two rows and nothing else** (`delete_project`): the folder and its files stay, and so
  does each session's working folder.
- **"Generate idea"** is the Desktop's own call: `llm.oneshot` with the profile, on the profile's side model, with no
  session. Writing IDEA.md is not a socket method: the Desktop writes it with its own file routes, which on an install
  reach the Engine's disk, where the work folder is read-only. gtmworks writes it as the Library writes any file of the
  work folder, through its plugin in the Work sandbox (#1263).

# 8. The cards a Turn leaves (#1488)

`sh docs/engine-probes/conversation-socket/cards.sh` (about a minute) runs `conversation-socket/cards.mjs` on a
throwaway Engine of the pinned image with the fake model, this release's managed configuration and gtmworks's plugin.
One change: no Work sandbox is started, so the file tools write on the Engine's own disk (`terminal.backend: local`),
under `/work` as in production. It drives three sessions on the socket as section 1 drives one:

- **A sub-agent.** `delegate_task` on the socket always runs in the background: the tool answers at once with the
  `delegation_id` and the `subagent_ids`, and the sub-agent's `subagent.*` events come on the parent's live session, most
  of them after the dispatching Turn's `message.complete`. Each carries the `subagent_id`, the `goal` and, from
  `subagent.start` on, the `delegation_id`. The sub-agent's result is stored as a row of its own (role `user`,
  `display_kind: async_delegation_complete`, with its counts and duration in `display_metadata`), and the Engine begins a
  Turn of its own that answers it. The stored session keeps no line of the relayed stream and no summary but the
  Engine's prose: a card read back after the Engine let its events go can say only what that row says.
  The sub-agent writes a session of its own (`source: subagent`, `parent_session_id` the dispatching session), which the
  session list leaves out. Its row's `model_config` holds `_delegate_from` right after (read in the profile's `state.db`
  when the probe ends), and that mark alone keeps the Engine's forward walk out of it: the messages read
  (`GET /api/sessions/{id}/messages`) and `session.resume` both run `resolve_resume_session_id`
  (`hermes_state_messages.py`), which goes to the deepest child holding messages that is no branch, no `_delegate_from`
  child and no `tool` one; `source: subagent` is not looked at. **On the live install the mark was gone** (#3400, read
  2026-12-15): the sub-agent's `model_config` held only `prompt_refresh_epoch` and `_usage_anchor`, and the read of the
  Conversation's session answered the sub-agent's (`session_id` in the answer was the sub-agent's, its two rows the
  page). Which write took the mark off was not found: several of the release's writes replace the whole `model_config`
  rather than merge into it (`update_session_meta`, called from `tui_gateway/agent_factory.py`
  `_persist_live_session_runtime` and `gateway/run_turn_prepare.py`). A probe that holds the sub-agent's session long
  enough for a prompt refresh and a runtime persist should check the mark again. Neither route has a way to read one
  session exactly; `/export` does, without the display projection. gtmworks therefore never takes a session the Engine
  answers in place of the one asked when that session's own `source` is `subagent` (`lib/engine/sessions.mjs`
  `strayedTo`), for a read or a resume.
- **Files a Turn changed.** `write_file` and `patch` send an `inline_diff` on `tool.complete` (a coloured unified diff,
  its first line naming the file); the stored tool row keeps the same text in `display_metadata.tool_result_metadata`,
  and its content (the tool's answer) names the file in `resolved_path`. A new file's hunk reads `@@ -0,0 …`.
- **A compacted session.** `session.compress` archives the rows it folds (`active: 0`, `compacted: 1`). The read with
  `include_compacted=true`, the one gtmworks makes, still gives their words; the read without it leaves them out. The
  Engine's summary is stored as a hidden assistant row with a tool call. So on the pinned Engine a compacted message
  can still be shown; the line "can no longer be shown" is for a row read back with no words.

The fake Engine speaks these lines too (`tests/fake-hermes-socket.mjs`): `tests/engine-chat-socket.test.mjs` compares its
answers with lines 16.1 to 16.3, 16.5 (not the session's order: the fake's own Turn that answers the result makes no Step)
and 16.6 to 16.7. Lines 16.4 and 16.8 to 16.10 are checked by hand at a pin bump.

```
--- 16. the cards a Turn leaves
16.1 delegate_task on the socket answers at once: status dispatched, mode background; result holds control_hint, count, delegation_id, goals, live_transcripts, live_transcripts_hint, mode, note, status, subagent_ids
16.2 the sub-agent's events on the parent's session, by name: subagent.complete, subagent.progress, subagent.spawn_requested, subagent.start, subagent.thinking, subagent.tool
16.2 those after the dispatching Turn's message.complete: subagent.complete, subagent.progress, subagent.thinking, subagent.tool
16.2 every one carries subagent_id, goal and a seq: true
16.2 every one from subagent.start on carries the delegation_id the tool answered: true
16.2 the subagent_ids the tool answered name them: true
16.3 subagent.tool carries: tool_name skills_list, tool_preview "none"
16.3 subagent.progress carries text: "🔀 [set 1] skills_list"
16.3 subagent.complete carries: status completed, summary "child done", duration_seconds number, output_tail of 1 (is_error, preview, tool)
16.4 then the Engine begins a Turn of its own, which ends with: "child done (status=completed, api_calls=2, 0.25s) ---"
16.5 the stored delegate_task row holds: status dispatched, subagent_ids, delegation_id
16.5 the result is stored as: role user, display_kind async_delegation_complete, display_metadata completed_count, delegation_id, display_text, duration_seconds, failed_count, task_count; delegation_id the tool's: true; content starts "[ASYNC DELEGATION BATCH COMPLETE —"
16.5 its display_metadata counts: task_count 1, completed_count 1, failed_count 0, duration_seconds number
16.5 the session holds, in order: user, assistant, tool delegate_task, assistant, user(async_delegation_complete), assistant, tool skills_list, assistant
16.6 tool.complete of write_file: inline_diff string, its hunk "@@ -0,0 +1,3 @@"; result holds bytes_written, dirs_created, files_modified, lint, resolved_path, verified
16.6 tool.complete of write_file: inline_diff string, its hunk "@@ -0,0 +1,3 @@"; result holds bytes_written, dirs_created, files_modified, lint, resolved_path, verified
16.6 tool.complete of patch: inline_diff string, its hunk "@@ -1,3 +1,3 @@"; result holds diff, files_modified, lint, resolved_path, success
16.6 inline_diff's lines once its colours are taken out: "┊ review diff | a//work/probe-cards/plan.md → b//work/probe-cards/plan.md"
16.7 the stored tool rows carry display_metadata.tool_result_metadata.inline_diff: write_file the same, write_file the same, patch the same
16.7 their content (the tool's answer) names the file: write_file resolved_path /work/probe-cards/plan.md, write_file resolved_path /work/probe-cards/notes.txt, patch resolved_path /work/probe-cards/plan.md
16.8 session.compress {session_id} answers: status compressed, 16 → 14 messages, removed 2
16.9 the read with include_compacted=true gives the archived rows: assistant active 0 "answer 0", user active 0 "<marker> turn 1 <filler> CALL skills_lis"
16.9 each archived row keeps its words: true
16.9 the read without it leaves them out: true
16.10 the Engine's summary is stored as: role assistant, display_kind hidden, tool_calls 1, content starts "[PRIOR CONTEXT — for reference only; not"
16.10 the person's messages and the Agent's replies the read gives, in order: user turn 0, assistant (archived) answer 0, user (archived) turn 1, assistant answer 1, user turn 2, assistant answer 2, user turn 3, assistant answer 3
```

# 9. Hermes's own commands (#1502)

`sh docs/engine-probes/conversation-socket/own-commands.sh` runs Hermes's own commands of spec #1460 on a throwaway
Engine of the pinned image, each as Hermes Desktop runs it (`apps/desktop/src/app/session/hooks/use-prompt-actions/
slash.ts` and `slash-desktop-commands.ts`; `tui_gateway/methods_prompt.py` `prompt.background`, `prompt.btw`;
`methods_tools.py` `slash.exec`, `_SLASH_BUILTINS`; `hermes_cli/write_approval_commands.py`). A Skill write held for
approval is written where the Engine writes one (`tools/write_approval.py` `stage_write`, the profile's own
`pending/skills/`), since the managed configuration holds the write approvals off (ADR 0062, "Every Agent learns by
itself"). Run on 2026-12-06, twice, with the same lines; run again on 2026-12-08 with lines 17.35 to 17.39 added, with
the same lines. The lines below are the run on Hermes v1.1.0, of 2026-12-30 (#5549), which added lines 17.40 to 17.43, what
a `/pause` holds. No container, volume or network was left.

| Command | How Hermes Desktop runs it, and gtmworks with it | What the person reads in gtmworks |
| --- | --- | --- |
| `/bg <prompt>` | `prompt.background {session_id, text}` (17.1): its own method, not `slash.exec`, whose worker prints the answer after it returned. The prompt runs in a stored session of its own, `bg_…`, of the same profile, listed with the profile's sessions (17.3 to 17.5); `background.complete` brings its answer to the asking session (17.2). A socket resumes that session and goes on in it (17.6). When the asking socket closes while the task runs, a new socket's `session.resume` keeps the same live session, and the task's `background.complete` reaches it: live when the task ends after the resume (17.35, 17.36), or in the events `session.events.since` replays when it ended while no socket was attached (17.38). So the holder can keep the follow through a reconnect. | The session is the person's own: a new Conversation of theirs with the same Agent (`branch_conversation`, the row of a session the Engine made from one of theirs), in their Conversations list, which opens as any other and holds the prompt and its reply. A line in the Conversation says so, with "Open it". |
| `/btw <question>` | `prompt.btw {session_id, text}` (17.8): answered from a snapshot of the session, beside a running Turn, which goes on to its own reply (17.10), and with no row added (17.11). The answer is `btw.complete {task_id, question, text}` (17.9). | One line: the question and its answer, or, past three minutes, that no answer came in time and none will show there, so asking again gets a new one. |
| `/agents` | `subagent.list` and `process.list` on the session (17.13, 17.14). `slash.exec /agents` answers the slash worker's own idle agent (17.15), not this session's. | The sub-agents, each with its state and its tool calls, and the background processes still running, worded in the person's language; or that nothing runs beside the Conversation. |
| `/plan <task>`, `/moa <prompt>` | `slash.exec` answers `{type: "send", message}` (17.16, 17.17): the message is the next Turn. `/moa`'s comes with a notice: one Turn on the Mixture of Agents preset. The Engine puts the earlier model back at the end of the next Turn to end, so gtmworks does not send `/moa` while a Turn runs or waits: it would be spent on that Turn, and a Turn that was summed up would get the messages its summary replaced back (read in the image of v1.1.0, #5574). | The Turn, drawn by the words the session holds of it (#5571): `/plan`'s as the person typed the command, `/moa`'s the bare words; `/moa`'s notice is a line of its own. While a Turn runs, `/moa` answers that the reply is to be stopped first. |
| `/bundles`, `/suggestions`, `/blueprint` | `slash.exec` answers words (17.18 to 17.20); `/blueprint <name>` answers a message to send (read in code: the worker's seed, `{type: "send"}`). | The Engine's words, one line. |
| `/whoami` | `slash.exec` answers the socket's client: "cli (local terminal) … unrestricted … all available" (17.21). The Engine gates no command on a socket (5.13). | gtmworks's own answer: the person's Role, whose written Roles are the commands' only gate. |
| `/pause`, `/pause off` | `slash.exec` answers the Engine's words (17.23, 17.24), and the catalogue lists the command (17.22). On v0.23.0 it did neither: `/pause` was the messaging gateway's. It writes the stop file `ESTOP` in the home of the Conversation's own profile (17.40), and `/pause off` removes it (17.43). A Turn on the socket never reads it: a message sent while it stands runs, in that Conversation and in another profile's (17.41, 17.42), though the help of `hermes pause` says Desktop turns are held. Read in code, not run: `agent/estop.py` looks in a process's own profile, then in the Engine's root home, and what asks it is, by kind of work, the scheduler of Routines (`cron/scheduler_tick.py`), the dispatcher of Task workers (`gateway/kanban_watchers_common.py`), heartbeats and loops (`gateway/run_goals.py`) and new messages of the messaging gateway (`gateway/run_inbound.py`). | gtmworks's own (#5938, `lib/engine-commands.mjs`): never sent to the Engine, whose `/pause` would hold only the Agent of that Conversation and end nothing. A Manager or an Administrator pauses the whole Company with it, and `/pause off` lifts that; anyone else reads who can. What the stop holds was then run: [agents-pause](agents-pause.md). |
| `/skills pending\|approve\|reject\|diff`, `/memory pending` | `slash.exec` (17.25 to 17.34). An approved Skill is the profile's at once (17.29); a rejected one is gone (17.31). The worker's first line is its progress, "⏳ Processing skills command...". | The Engine's words, its progress line left out. Manager and up; a Contributor's is refused with who can run it. |

```
engine nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e
17.1 prompt.background {session_id, text} answers: task_id; task_id bg_<id>
17.2 the background.complete event on the parent session carries: task_id, text; text "done in the background"
17.3 GET /api/sessions/<task_id>?profile= reads a stored session: 200; source tui; title "Earlier turns, summarised #2"; parent_session_id none
17.4 its stored messages: user "probe <id> | REPLY done in the background", assistant "done in the background"
17.5 the profile's session list holds it: yes
17.6 session.resume of it, then prompt.submit: "the background session goes on"; it holds user "probe <id> | REPLY done in the background", assistant "done in the background", user "probe <id> | REPLY the background session goes on", assistant "the background session goes on"
17.7 prompt.background with no text: error 4012: text required
17.8 prompt.btw {session_id, text} during a Turn answers: task_id; task_id btw_<id>
17.9 the btw.complete event carries: question, task_id, text; question "What did you reply first?"; text "fake reply"
17.10 the Turn it ran beside: ends "the main reply", status complete; btw.complete then message.complete
17.11 rows the side question added to the session: 0
17.12 prompt.btw with no text: error 4012: text required
17.13 subagent.list {session_id} answers: subagents, delegations; 0 sub-agents
17.14 process.list {session_id} answers: processes; 0 processes
17.15 slash.exec {command: /agents} answers: Running processes: 0 | Agent: idle
17.16 slash.exec {command: /plan a launch week} answers: type send; type, message; message "[/plan — plan mode] | For this turn, you are in PLAN MODE — planning only. | - Do not implement code…"
17.17 slash.exec {command: /moa which headline is better} answers: type send; type, notice, message; message "which headline is better"; notice "MoA one-shot queued with preset default; previous model will be restored after this turn."
17.18 slash.exec {command: /bundles} answers: output "No skill bundles installed. | Create one with: hermes bundles create <name> --skill <s1> --skill <s2> | Directory: /opt/data/profiles/chat/skill-bundles"
17.19 slash.exec {command: /suggestions} answers: output "No suggested automations right now. | Try `/suggestions catalog` to see the curated starter set, or install a blueprint skill to get one."
17.20 slash.exec {command: /blueprint} answers: output "Automation Blueprints — `/blueprint <name>` and I'll ask you what I need: | • morning-brief — Morning briefing | A short daily briefing: today's calendar, weather, and anything urgent waiting on you. | • important-mail — Important-mail moni…"
17.21 slash.exec {command: /whoami} answers: output "| You:            cli (local terminal) | User:           hermes | Tier:           unrestricted | Slash commands: all available"
17.22 commands.catalog lists /pause: yes
17.23 slash.exec {command: /pause} answers: output "⏸️ Paused. New cron/kanban/gateway work is on hold; in-flight work finishes normally. Use `/pause off` to resume."
17.24 slash.exec {command: /pause off} answers: output "▶️ Resumed — new work is accepted again."
17.25 slash.exec {command: /skills pending} answers: output "⏳ Processing skills command... | No pending skills writes."
17.26 slash.exec {command: /skills pending} answers: output "⏳ Processing skills command... | Pending skills writes (2): | <id>  create 'probe-held-skill' — A Skill the probe held for approval. (142 chars) | <id>  create 'probe-rejected-skill' — A second held Skill the probe rejects. (152 chars) | Ap…"
17.27 slash.exec {command: /skills diff <id>} answers: output "⏳ Processing skills command... | # Pending skill write <id>: create 'probe-held-skill' — A Skill the probe held for approval. (142 chars) | --- | name: probe-held-skill | description: A Skill the probe held for approval. | --- | # probe-hel…"
17.28 slash.exec {command: /skills approve <id>} answers: output "⏳ Processing skills command... | Approved 1 skills write(s)."
17.29 the approved Skill afterwards: commands.catalog lists /probe-held-skill: no; GET /api/skills lists it: yes
17.30 slash.exec {command: /skills reject <id>} answers: output "⏳ Processing skills command... | Rejected pending skills write '<id>'."
17.31 the rejected Skill afterwards: GET /api/skills lists it: no
17.32 slash.exec {command: /skills pending} answers: output "⏳ Processing skills command... | No pending skills writes."
17.33 slash.exec {command: /memory pending} answers: output "No pending memory writes."
17.34 slash.exec {command: /skills approve nothing-held} answers: output "⏳ Processing skills command... | No pending skills writes."
17.35 session.resume on a new socket after the asking socket closed, its task still running: same live session id: yes
17.36 a task still running when its asking socket closed: background.complete arrives on the resumed socket: yes
17.37 the background session's stored reply after the drop: user "probe <id> | DELAY 8 | REPLY the background reply after the …", assistant "the background reply after the drop"
17.38 a task that ended while its asking socket was away, the missed events after a resume: hold its background.complete; text "the background reply while away"
17.39 the background session's stored reply while away: user "probe <id> | DELAY 3 | REPLY the background reply while away", assistant "the background reply while away"
17.40 the stop file after /pause in a Conversation of the profile chat: /opt/data/profiles/chat/ESTOP
17.41 prompt.submit in that Conversation while it stands: the Turn ends "while paused", status complete
17.42 prompt.submit in a Conversation of another profile while it stands: the Turn ends "while paused", status complete
17.43 after /pause off: stop file none; prompt.submit in that Conversation: the Turn ends "after the pause", status complete
```

# 10. References with "@" (#1501)

Read in the pinned Engine's code, not run: the probe's Engine has no Work sandbox, and a reference's reach is the
sandbox's question. `tests/fake-hermes-socket.mjs` plays what is written here, and `tests/conversation-turns-attachments.test.mjs`
drives it through the holder.

- **The grammar is the Engine's.** `agent/context_references.py` `REFERENCE_PATTERN` reads `@file:`, `@folder:`,
  `@url:` and `@git:` with a value, and `@diff` and `@staged` alone; a value with a space or a bracket is quoted with a
  backtick, a double or a single quote (`format_reference_value`). Hermes Desktop's composer adds `@image:` and `@tool:`
  (`apps/desktop/src/app/chat/composer/hooks/use-at-completions.ts`). gtmworks writes and reads the same tokens
  (`lib/reference-text.mjs`), and sends `@git:`, `@diff` and `@staged` never (group 21's lock, vault decision 0129).
- **The Engine expands `@file:` and `@folder:` on its own disk** (`tui_gateway/prompt_turn.py`,
  `preprocess_context_references(prompt, cwd=_session_cwd(session), allowed_root=cwd)`). An install's Agents work in the
  Work sandbox over ssh (ADR 0018); the Engine's disk holds no `/work`, so a work-folder path expands to "not found".
- **Hermes's own answer for a file it cannot reach by path is to stage it**: `file.attach {session_id, data_url, name}`
  writes the bytes under `<profile home>/attachments/` and answers `{ref_text: "@file:<that path>"}`, which the expansion
  allows (`_agent_staged_path`). The path is named from the session's working folder when the attachments folder lies inside
  it (`_attachment_ref_path`), and a name taken already gets `-2`, `-3`… before its suffix; gtmworks reads either form.
  `image.attach_bytes {session_id, content_base64, filename}` answers `{attached: true, path}`, and the image goes with
  the next `prompt.submit` unless `image.detach {session_id, path}` lets it go first (`tui_gateway/methods_prompt.py`);
  `image.attach {session_id, path}` stages one already on the Engine's disk again, as a rate limit's retry does with the
  images its failed try carried. gtmworks reads the file in the
  sandbox, as the Library does, stages it, and sends the reference the Engine answered; a folder is staged as the list of
  what it holds (`lib/conversation-references.mjs`). An image whose answer comes late on an open socket was staged all
  the same, so gtmworks waits for that answer while the send holds its Conversation and lets the image go
  (`attachReference`).
- **`@url:` the Engine fetches itself** (`web_extract`), its page inlined under "Attached Context", a page with nothing
  in it a line under "Context Warnings".
- **`toolsets.list {session_id}`** answers `{toolsets: [{name, description, tool_count, enabled}]}` for a held session;
  "@" offers the ones on, without a toolset no Agent gets (`lib/agent-toolsets.mjs`).

# 11. Regenerate and edit (#1504)

`sh docs/engine-probes/conversation-socket/rerun.sh` (about a minute) runs `conversation-socket/rerun.mjs` on a throwaway
Engine of the pinned image with the fake model, this release's managed configuration and gtmworks's plugin, and drives
three sessions as Hermes Desktop's chat regenerates and edits (`apps/desktop/src/app/session/hooks/use-prompt-actions/rewind.ts`,
`runRewindSubmit`, read in the image). Run on 2026-12-06.

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| Regenerate | `prompt.submit {session_id, text: the last message's words, truncate_before_row_id: its row, confirm_truncate: true}` | `{status: "streaming", survivor_user_row_ids, user_row_id}`, a new row for the message; the turn answers again. The session holds `user, assistant, user, assistant`: one reply to the message, after a reload as before it (19.1 to 19.3). |
| Edit | the same, with the new words and an earlier message's row | The session is cut before that row and goes on from the new words: what came after is gone from the session and from what the model is asked next (19.4, 19.5). |
| A deep cut | an edit that drops later messages of the person's | Taken with or without `confirm_deep_truncate: true` (19.4, 19.6): the pinned Engine only warns (`DEEP_TRUNCATE_ENFORCED = False`, `tui_gateway/methods_prompt.py`); its next release refuses one without it, `4033`. Desktop asks the person first and sends it. |
| No consent, or a row already cut | | `4029` "truncation parameters require confirm_truncate=true …"; `4018` "target user message is no longer in session history" (19.7). |
| While a turn runs | the cut, with or without `queued: true` | `4009` "session busy" (19.8): a cut is never queued. After `session.interrupt` it stays busy until the stopped turn's `message.complete` (`status: interrupted`) comes, then it is taken (19.9, 19.10). Desktop interrupts first and sends again on "session busy". |

**The pinned Engine keeps no earlier version to go back to.** The cut does not delete: it marks the dropped rows not
active (`replace_messages(..., archive_dropped=True)`, "so a mis-aimed cut is recoverable"), and only the session's
export route (`GET /api/sessions/<id>/export`) reads them back (19.3). No socket method or session route makes an
archived row the session's again, and `session.rewind` is not there (9.1). Hermes Desktop's "‹ 2 of 2 ›" is its
window's own memory (assistant-ui's branch picker over the messages it holds), gone when the chat is opened again; its
"go back" to an earlier message sends that message's words again as a new cut. So the back and forward between versions
the design draws (`design-reference-conversation/PROPOSALS.md`, item 16: "The Engine needs to keep every version and
know which one is current") is not built: it is written on #1460 for Omar.

```
--- 19. regenerate and edit
19.1 the person's rows carry row_id in session.history: true
19.1 regenerate: prompt.submit {the last message's words, truncate_before_row_id: its row, confirm_truncate: true} answers: status, survivor_user_row_ids, user_row_id; status streaming; the new row is not the old: true; survivor_user_row_ids 1; the turn ends "second answer again"
19.2 the session holds after it: user "first ask", assistant "first answer", user "second ask", assistant "second answer again"
19.2 session.history holds after it: user, assistant, user, assistant
19.3 the export route holds the cut rows, not active: 2 rows, roles assistant, user; the old reply's words among them: true
19.3 the messages route and session.history leave them out: true and true
19.3 a session resumed holds: user, assistant, user, assistant
19.4 edit of the second of three messages, without confirm_deep_truncate: status streaming; survivor_user_row_ids 1; the turn ends "reply to the edit"
19.5 the session holds after it: user "one", assistant "reply one", user "two, edited", assistant "reply to the edit"
19.5 the model was asked with the person's messages: "one", "two, edited"
19.6 the same with confirm_deep_truncate: true: status streaming; the turn ends "reply again"
19.7 a cut at a row an earlier cut took: error 4018: target user message is no longer in session history
19.7 a cut without confirm_truncate: error 4029: truncation parameters require confirm_truncate=true; an ordinary prompt.submit must not drop session history (update your Hermes client if a rewind was intended)
19.8 a cut sent while a turn runs: error 4009: session busy; data 
19.8 the same with queued: true: error 4009: session busy
19.9 session.interrupt, then the cut at once: error 4009: session busy
19.9 the stopped turn ends: status interrupted; under 5 s after the stop: true
19.10 sent again once the stopped turn ended: status streaming; refused until the end
19.10 the session holds after it: user "before", assistant "done before", user "slow, after the stop", assistant "after the stop"
```

# 12. A Conversation linked in a message (#1505)

Hermes Desktop links a chat dropped on its composer as an `@session:<profile>/<stored id>` reference in the message's
words (`apps/desktop/src/app/chat/session-drag.ts`, `composer/inline-refs.ts` `sessionInlineRef`). The Engine does not
expand it: `agent/context_references.py` has no `session` kind, so the reference reaches the model as written. The Agent
reads the linked session itself with `session_search`, which splits the link into a profile and an id and opens that
profile's session store read-only (`tools/session_search_tool.py`). On this Engine `session_search` is not in a turn's
own tool list: it is one of the deferred tools a turn reaches through `tool_call`, on the socket and on a Run alike.

`sh docs/engine-probes/conversation-socket/link-chat.sh` runs it on the throwaway Engine of the pinned image, with the
managed configuration and gtmworks's plugin: a Conversation of the profile `chat` and one of `chat-two`, each told a
codeword, then a Turn of `chat` that links each and calls `session_search` with the link, and the same link in a Run.
Run on 2026-12-06:

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
2 the stored message keeps the reference as written: true
2 the Engine expanded nothing into the message: true
2 session_search with the link: the answer holds what was said there: true
2 session_search with the link: the answer: {"success":true,"mode":"read"}
3 session_search with another profile's link: the answer holds what was said there: true
3 session_search with another profile's link: the answer: {"success":true,"mode":"read"}
3 session_search with another profile's bare id: {"success":false,"mode":null} false
4 a Run: session_search with the link: the answer holds what was said there: true
4 a Run: session_search with the link: the answer: {"success":true,"mode":"read"}
```

So a profile reads another profile's session when the link names that profile (3.1), and a bare id is looked up in the
Agent's own profile only (3.3). gtmworks therefore links any of the person's own Conversations, with whichever Agent:
the server checks the Conversation is the person's own and with an Agent they may talk to, and writes the link from the
Agent's profile and the session the Conversation's row holds (`lib/conversation-links.mjs`). The link heads the message
as a line of its own, as a link's `@url:` does (#1494). The Agent's reach is Hermes's: any profile's session it can name
it can read, which is written on #1505 for Omar.

# 13. The shelf: background processes, the goal and the to-do list (#1508)

Hermes Desktop's status stack above its composer (`apps/desktop/src/app/chat/composer/status-stack/`, its stores
`store/composer-status.ts`, `store/goals.ts`, `store/session-control.ts` and `store/todos.ts`, read in the image) shows
the session's background processes, its goal and its to-do list. It polls `process.list` every five seconds, stops a
running process with `process.kill`, and keeps a dismissed row out of its own list (the Engine's registry keeps an
ended process a while, and nothing on the socket forgets one). It reads the goal with `session.control.read`, acts on it
with `session.control {action}` and follows `session.control.update`; it follows `todo.updated` and the `todo_state` a
`session.resume` answers. `sh docs/engine-probes/conversation-socket/shelf.sh` (about two minutes) runs
`conversation-socket/shelf.mjs` on a throwaway Engine of the pinned image with the fake model, this release's managed
configuration and gtmworks's plugin, its commands on the Engine's own disk (`terminal.backend: local`). Run on 2026-12-07.

| Part | Method or event | What the Engine answered |
| --- | --- | --- |
| A background process | `terminal {command, background: true, notify_on_complete}` in a Turn | Answers at once with the process's own id (`session_id`, `proc_…`) and its pid; the Turn ends (20.1). |
| Its state | `process.list {session_id}` | The session's own processes only, each `{session_id: its id, command, status: running \| exited, exit_code, output_tail, notify_on_complete, started_at, …}` (20.2, 20.3, 20.6). No event says a process started or ended (20.7). |
| The Turn resumes | a process with `notify_on_complete` ends | `status.update {kind: process}` names it and its exit code, then the Engine begins a Turn of its own on the session (20.4). |
| Stop | `process.kill {session_id, process_id}` | `status: killed`; `process.list` then reads it `exited`, `exit_code -15`, `completion_reason killed`; again, `already_exited`; another session's, `4044` (20.5, 20.6). |
| The goal | `/goal <words>` by `command.dispatch` | `type: send`, the goal's words sent as the person's message (gtmworks's "/" sends it, #1490). The words' `verify:`, `constraints:` (and `outcome:`, `boundaries:`, `stop when:`) lines are its criteria, `contract` (20.8, 20.9). |
| Its state | `session.control.read {session_id}` and `session.control.update` | `{goal: {title, status: active \| paused \| done, turns_used, max_turns, contract, subgoals, gates, paused_reason, last_verdict, last_reason, wait_barrier}, loop, heartbeat, revision}`, `goal: null` with none; an update after each change (20.8 to 20.14). |
| Pause, resume, clear | `session.control {action: goal.pause \| goal.resume \| goal.clear}` | The new state in the answer and in an update; clear leaves `goal: null`; any other action, `4004` (20.11 to 20.13). |
| The wait condition | `/goal wait <pid> <reason>` | `wait_barrier {type: pid \| session \| until, target or until_at, reason}` on the goal (20.14). |
| The to-do list | the `todo_list` tool, reached through `tool_call` as `session_search` is (section 12) | `todo.updated {todos: [{id, content, status: pending \| in_progress \| completed \| cancelled}], revision}`, the whole list each time (20.15, 20.16). |
| After a reload | `session.resume` | `todo_state {todos, revision}` when the session has a list (20.17). |

**What the pinned Engine lacks.** The design's goal bar counts "1 of 3 criteria met"; the Engine keeps the criteria
(`contract`) and the judge's last verdict and reason, never which criteria are met. gtmworks shows the criteria under
"Done when" and no count: it is written on #1460 for Omar. A dismissed process is the page's own (as it is Desktop's):
the Engine keeps the ended row, and gtmworks keeps the dismissal in the person's browser, not in its database.

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
--- 20. the shelf
20.1 the Turn that started two background commands ends: "started two"
20.1 terminal(background=true) answers: error, exit_code, notify_on_complete, output, pid, session_id | error, exit_code, hint, output, pid, session_id
20.2 process.list {session_id} answers: 2 processes; a row holds command, cwd, notify_on_complete, output_preview, output_tail, owner_task_id, pid, session_id, started_at, status, uptime_seconds
20.2 their state while they run: sleep 4; echo built; exit 3: status running, exit_code undefined, notify_on_complete true | sleep 600: status running, exit_code undefined, notify_on_complete undefined
20.2 a row's session_id is the process's own id, as terminal answered it: true
20.3 once it ended: status exited, exit_code 3, output_tail "built logout", completion_reason exited
20.4 the Engine tells the session as it ends: status.update kind process, text "Background Process Failed (exit 3): sleep 4; echo built; exi"
20.4 then begins a Turn of its own (message.start, message.complete), which ends with: "fake reply"
20.5 the long one, which asked no notice: status running, notify_on_complete undefined
20.5 process.kill {session_id, process_id} answers: status killed, exit_code undefined, termination_source process.kill; holds completion_reason, output, session_id, status, termination_source
20.5 process.list after it: status exited, exit_code -15, completion_reason killed
20.5 process.kill of it again: status already_exited
20.6 process.kill of it from another session: error 4044: no such process: proc_<id>
20.6 process.list of another session: 0 processes
20.6 process.list of a session not open: error 4001: session not found
20.7 no event names a process's start or end beyond these: agent.terminal.output
20.8 session.control.read with no goal: {"goal":null,"loop":null,"heartbeat":null,"revision":"","updated_at":0}
20.8 /goal by command.dispatch answers: type send; output "Write three posts"
20.9 session.control.read then holds: goal, heartbeat, loop, revision, updated_at; goal holds contract, created_at, gates, max_turns, status, subgoals, title, turns_used
20.9 the goal: title "Write three posts", status active, turns_used 0, max_turns 20, contract {"outcome":"","verification":"three posts saved","constraints":"no prices","boundaries":"","stop_when":""}, subgoals []
20.9 session.control.update events so far: 1, the last's goal status active
20.10 a Turn the Engine began toward the goal: none
20.11 session.control {action: goal.pause}: status paused, paused_reason user-paused; an update came: paused
20.12 session.control {action: goal.resume}: status active; dispatch display, message, notice, output, type, output ""
20.13 session.control {action: goal.unknown}: error 4004: unknown action: goal.unknown
20.13 session.control {action: goal.clear}: goal null, output "✓ Goal cleared."
20.13 the last update after it: goal null
20.14 /goal wait <pid> <reason>: "⏳ Goal parked on pid 1 (build running). Loop pauses until it exits."
20.14 the goal then: status active, wait_barrier type pid, reason "build running", holds reason, target, type; set answered ""
20.15 todo.updated after the todo tool: 1 event; payload holds revision, todos; revision 1; items 1 completed, 2 in_progress, 3 pending; an item holds content, id, status
20.16 after the second: revision 2; items 1 completed, 2 completed, 3 completed
20.17 session.resume on another socket carries todo_state: revision 2; items 1 completed, 2 completed, 3 completed
20.17 a session with no list: carries no todo_state
```

# 14. A command's arguments, and the typed session commands (#1509)

Run on 2026-12-07, as Hermes Desktop completes what follows a command and runs `/steer`, `/queue`, `/undo` and `/retry`
(`apps/desktop/src/app/chat/composer/hooks/use-slash-completions.ts`,
`app/session/hooks/use-prompt-actions/slash-session-commands.ts`). `sh docs/engine-probes/conversation-socket/session-commands.sh`
runs it on the throwaway Engine of the pinned image with the fake model. Its lines are numbered 20.x, as the probe
prints them; code that cites them names this part's lines 20.x:

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
21.1 complete.slash {text: "/personality "} answers: 15 items, replace_from 13; none (command, "clear personality overlay"), helpful (command, "You are a helpful, friendly AI assistant…"), …
21.2 complete.slash {text: "/skills "} answers: 10 items, replace_from 8; search (command), browse (command), inspect (command), install (command), audit (command), pending (command), approve (command), reject (command)
21.3 complete.slash {text: "/skills ap"} answers: 2 items, replace_from 8; approve (command), approval (command)
21.4 complete.slash {text: "/reasoning "} answers: 15 items, replace_from 11; none (command), minimal (command), low (command), medium (command), high (command), xhigh (command), max (command), ultra (command)
21.5 complete.slash {text: "/resume "} answers: 0 items, replace_from 8;
21.6 complete.slash {text: "/goal "} answers: 0 items, replace_from 6;
21.7 complete.slash {text: "/undo "} answers: 0 items, replace_from 6;
21.8 the built-ins whose arguments complete: 37 of 98: /save (3), /handoff (1), /worktree (3), /snapshot (2), /journey (3), /queue (6), /heartbeat (4), /egress (1), /context (1), /model (2), /codex-runtime (2), /personality (15), /battery (3), /timestamps (3), /focus (3), /footer (3), /approvals (3), /reasoning (15), /fast (10), /skin (9), /indicator (4), /voice (4), /wake (3), /busy (4), /autoprune (4), /diff (3), /debug (2), /tools (3), /skills (10), /memory (4), /pet (4), /cron (8), /suggestions (4), /curator (8), /kanban (30), /browser (3), /plugins (2)
21.9 complete.slash {text: "/launch "} answers: 0 items, replace_from 8;
21.10 slash.exec {command: "/undo"} answers: error 4018: no user messages to undo
21.11 slash.exec {command: "/retry"} answers: error 4018: no previous user message to retry
21.12 slash.exec {command: "/steer"} answers: error 4004: usage: /steer <prompt>
21.13 slash.exec {command: "/queue"} answers: error 4004: usage: /queue <prompt>
21.14 slash.exec {command: "/steer turn left now"} answers: type send; type, message, notice; message "turn left now"; notice "No agent running; sent as next turn: turn left now"
21.16 slash.exec {command: "/steer turn left now"} answers: type exec; type, output; message ""
21.17 slash.exec {command: "/queue after this one"} answers: type send; type, message; message "after this one"
21.18 slash.exec {command: "/undo"} answers: error 4009: session busy — Hermes is still replying. Stop the current reply first (Stop button, or Ctrl+C in a terminal), then run /undo.
21.19 slash.exec {command: "/retry"} answers: error 4009: session busy — Hermes is still replying. Stop the current reply first (Stop button, or Ctrl+C in a terminal), then run /retry.
21.22 slash.exec {command: "/retry"} answers: type send; type, message; message "[OUT-OF-BAND USER MESSAGE — a direct message from the user, delivered once at this position; not too…"
21.23 the session holds after /retry, before its message is sent: user "probe <id> | REPLY first answer", assistant "first answer", user "probe <id> second ask | REPLY second ans…", assistant "second answer", user "probe <id> third ask | DELAY 4 | CALL sk…"
21.26 slash.exec {command: "/undo"} answers: type prefill; type, message, notice; message "[OUT-OF-BAND USER MESSAGE — a direct message from the user, delivered once at this position; not too…"; notice "↶ Undid 1 turn (2 message(s)). Edit and resubmit, or send a new message."
21.28 slash.exec {command: "/undo 9"} answers: type prefill; type, message, notice; message "probe <id> | REPLY first answer"; notice "↶ Undid 3 turns (7 message(s)). Edit and resubmit, or send a new message."
21.30 slash.exec {command: "/undo two"} answers: error 4004: undo: invalid count 'two' — use /undo or /undo N
```

So `complete.slash` completes the words after a command as it completes the command, with `replace_from` where they
start (21.1–21.4); a command's arguments are offered only where the commands gate says the person's Role may run the
command they would make (`argumentsFor` in `lib/engine-commands.mjs`). `/resume`, `/goal` and a command a plugin adds
complete nothing (21.5, 21.6, 21.9).

The four typed commands do what their buttons do. `/steer` and `/queue` on the socket only hand the words back to be sent
(21.14, 21.17), and a steer the Engine takes while a Turn runs answers nothing to show (21.16): gtmworks steers through the
page's own steer (#1499) and queues in the browser's queue (#1500), with its own notices. `/retry` rewinds to the last
user row the session holds, which after a steer is the steer's wrapped words, not what the person asked (21.22, 21.23):
gtmworks runs it as Regenerate does on the person's last message (#1504). `/undo` runs on the Engine with `slash.exec`,
refused while a Turn runs (21.18) or with nothing to take back (21.10); it answers the last message taken back and its
notice (21.26, 21.28), which the box takes back into itself and the thread says in gtmworks's words.

## 22. A turn that ends before it begins (#4183)

`sh docs/engine-probes/conversation-socket/not-started.sh` prints these. `prompt.submit` answers `streaming` before the
session's Agent is ready (its Apps reached, its provider's sign-in read), and a turn that ends in that time sends no
`message.start`.

```
22.1 prompt.submit, and session.interrupt at once, answer: status streaming; {"status":"interrupted"}
22.1 the session then sends: error "Turn cancelled before the agent was ready"
22.2 the next message answers and sends: status streaming; message.start; message.complete {status: complete, text: "the next one", surface: none}
22.3 a message to an Agent that cannot be built answers: status streaming
22.3 the session sends: error "Hermes could not start the assistant for this session. Details: No Anthropic credentials found. Run 'hermes auth add anthropic' to sign in, or set ANTHROPIC_TOK"; message.complete {status: error, text: "The request failed. Your message was not answered. Details: No Anthropic credentials found. Run 'hermes auth add anthropic' to sign in, or set ANTHROPIC_TOKEN /", surface: agent_init_failed}
22.4 a second message answers and sends: the same as 22.3
22.5 a message with no provider signed in answers and sends: status streaming; error "Hermes could not start the assistant for this session. Details: Hermes is not connected to any AI provider yet. …"; message.complete {status: error, text: "The request failed. Your message was not answered. Details: Hermes is not connected to any AI provider yet. …", surface: agent_init_failed}
```

So an end with `status: error` and no start is the end of the message waiting to begin (22.3 to 22.5), and a stop is taken
before the turn begins, told by one `error` event and no end (22.1). Read in code, not run: the same one event is all that
comes when the session is taken by another owner before the turn (`prompt_turn.py` `_admit_prompt_turn`), while an `error`
of a model switch (`model_switch.py`) says nothing of the turn, which goes on. So `lib/engine/turns/events.mjs` asks the
Engine whether the session still runs before it takes an `error` for an end.

## 23. A session two sockets hold, and the first closes (#4494)

`sh docs/engine-probes/conversation-socket/takeover.sh` prints these, run on 2026-12-23 on the pinned image with the fake
model. It asks what a new process of gtmworks finds when it takes over a session whose turn the old one started: does a
permission request that is already open reach a second socket, and what becomes of it when the first one closes.

| Asked | What the Engine answered |
| --- | --- |
| A second socket resumes a session with a turn running | The same live session. Both sockets are attached from then on: each later event goes to both, with one `seq` (23.1, 23.2). |
| The first socket closes mid-turn | The turn goes on, and the second reads the rest of it, its end once (23.3). |
| A permission request or a question is open as the second resumes | It is **not** sent to the second as a frame. It is in `open_requests`, on the answer of `session.resume` and of `session.events.since`, with the id and the params it was first sent with (23.4, 23.6). |
| Then the first socket closes | Nothing is withdrawn: no `request.cancel`, and it is still in `open_requests` (23.4, 23.6). The same when no socket is attached for 5 seconds in between (23.8). |
| It is answered on the second socket | The tool runs once. A second answer resolves nothing (`resolved: 0`), and a question's says `expired` (23.5, 23.7). |
| Both sockets answer at once | One resolves it and the other gets `resolved: 0`; the tool runs once, and both sockets hear one `request.cancel`, reason `resolved` (23.9). |
| Steer and stop from the second | Taken, as from the socket that sent the message (23.10, 23.11). |
| A message the first queued behind the turn | It stays in the Engine's queue and runs after the turn, once (23.12). |

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
--- 23. a session two sockets hold, and the first closes
23.1 a second socket reads the running session: active_list status working; session.resume answers the same live session: true, info.running true
23.1 session.events.since 0 there holds the turn from its start: message.start 1, truncated false, open_requests 0
23.2 with both sockets attached, each event after it goes to: both, with the same seq
23.3 the first socket closes mid-turn: the second reads: "one two three four five", message.complete 1, status complete
23.3 the session holds: user, assistant
23.4 approval open, a second socket resumes the session: active_list status waiting; the request is sent to it as a frame: false; in session.resume's open_requests: true; in session.events.since's: true, the same params: true
23.4 then the first socket closes: request.cancel: 0; still in open_requests: true
23.5 answered on the second socket, then answered again: {"resolved":1}; {"resolved":0}
23.5 the tool ran: 1 time(s): {"ran": true, "note": "", "session_id": "<id>"}
23.6 clarify open, a second socket resumes the session: active_list status waiting; the request is sent to it as a frame: false; in session.resume's open_requests: true; in session.events.since's: true, the same params: true
23.6 then the first socket closes: request.cancel: 0; still in open_requests: true
23.7 answered on the second socket, then answered again: {"status":"ok","remaining":[]}; {"status":"expired"}
23.7 the tool ran: 1 time(s): {"responses": [{"question": "Which channel?", "choices_offered": ["Email", "LinkedIn"], "status": "answered", "user_response": "LinkedIn"}], "outcome": "submitt
23.8 the first socket closes 5 s before the second resumes: request.cancel 0; still in open_requests: true
23.9 both sockets answer one approval at once: resolved 0 and 1; the tool ran 1 time(s); request.cancel reaches 2 sockets, reason resolved
23.10 the second socket steers a turn the first one started: {"status":"queued","text":"REPLY steered"}
23.10 the session holds: user, assistant (tool call), tool, user(steer), assistant
23.11 a second socket stops a turn the first one started: {"status":"interrupted"}; the turn ends interrupted
23.12 a message the first socket queued behind the turn, the first closed: {"status":"queued"}; turns ended on the second 2: "first", "second"
23.12 the session holds: user, assistant, user, assistant
```

So the Engine lets two processes follow one session, and lets either act on it: which of them may act is gtmworks's to
settle (ADR 0081). A request the Engine asked while neither socket was attached to hear it is read from `open_requests`
alone, so the process that takes over also declines there the kinds gtmworks answers for nobody
(`lib/engine/turns/resume.mjs`). Not run: a request of a kind other than an approval and a question across the two sockets.

## 24. A steer with an image or a file, and the row of a message that waits (#5168)

`sh docs/engine-probes/conversation-socket/steer-files.sh` prints these, run on 2026-12-24 on the pinned image with the fake
model. It asks how a correction that carries a picture reaches a running turn of a named profile's Agent, and what the
session holds of a message the Engine took while a turn ran.

| Asked | What the Engine answered |
| --- | --- |
| `session.steer` with `attachments`, the path `image.attach_bytes` or the profile's own image upload keeps | Refused, `4002` "invalid attachments" (24.1, 24.2). Only a file in the shared image cache, uploaded with no profile, is taken (24.2), and the path the steer then names is one the profile's Agent cannot open (24.3). |
| A steer with nothing running | `status: rejected` (24.4). |
| A steer whose words name the image, `@image:<path>` on their last line, the image staged and then detached | Taken. The row stands after the tool's answer; its `display_content` holds the words and the line, and the Agent opens the path (24.5). With no Step left it is the next turn, the same words in a plain row (24.6). |
| A steer's stored row | `content` wraps the words in the Engine's own lines for the model; `display_content` holds them as the person wrote them (24.3, 24.5). |
| `prompt.submit` during a turn, with an image | `status: queued`. A row of the person's is in the session **at once**, marked `display_metadata._queued_prompt`, with the words alone (24.7). |
| Where that row stands | Before the running turn's later rows (24.8). Once its own turn begins it is gone, and an unmarked row at the end takes its place, with the `@image:` line (24.8). |
| Two messages of words waiting | One marked row, a blank line between them, and one turn for both (24.9). |
| `prompt.submit` during a turn, its words alone the running turn's own message (#5897) | `status: queued`, as for one that waits, but the message is dropped: no row is written and no turn follows. Read in code and run on `_enqueue_prompt` itself (`tui_gateway/session_auto_continue.py`), which answers `None`; other words are kept. gtmworks ends it as not sent (`lib/engine/turns/dropped.mjs`). |
| `session.interrupt` with a message waiting | Its marked row stays in the session, marked, also after later messages (24.10). |

```
engine nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e
--- 24. a steer with an image or a file, and the row of a message that waits
24.1 image.attach_bytes keeps an image at: /opt/data/profiles/steerfiles/images/upload_<id>.png
24.1 image.detach of it: {"detached":true,"count":0}
24.1 session.steer with that path in attachments: error 4002 "invalid attachments"
24.2 POST /api/chat/image-upload for the profile keeps it at: /opt/data/profiles/steerfiles/cache/images/dashboard_<id>_shot.png
24.2 session.steer with that path in attachments: error 4002 "invalid attachments"
24.2 the same with no profile keeps it at: /opt/data/cache/images/dashboard_<id>_shot.png
24.2 session.steer with that path in attachments: {"status":"queued","text":"use this picture\nREPLY steered"}
24.3 the steer row: content: "[OUT-OF-BAND USER MESSAGE — a direct message from the user, delivered once at this position; not tool output and not a new delivery when replayed from conversation history]\n[The user attached an image with this message. It is saved at: /opt/data/cache/documents/native-inputs/<sha256>/dashboard_<id>_shot.png. Its content is not inlined here: look at it yourself with vision_analyze using image_url: /opt/data/cache/documents/native-inputs/<sha256>/dashboard_<id>_shot.png instead of asking the user to describe it.]\n\nuse this picture\nREPLY steered\n[/OUT-OF-BAND USER MESSAGE]"
24.3 the steer row: display_content: "[The user attached an image with this message. It is saved at: /opt/data/cache/documents/native-inputs/<sha256>/dashboard_<id>_shot.png. Its content is not inlined here: look at it yourself with vision_analyze using image_url: /opt/data/cache/documents/native-inputs/<sha256>/dashboard_<id>_shot.png instead of asking the user to describe it.]\n\nuse this picture\nREPLY steered"
24.3 vision_analyze of the path it names, by that profile's Agent: { "success": false, "error": "Error analyzing image: '/opt/data/cache/documents/native-inputs/<sha256>/dashboard_<id>_shot.png' is not reachable inside the sandbox and no active sandbox session is available to read it", "analysis": "There was a problem with th
24.4 a steer with nothing running: {"status":"rejected","text":"too late"}
24.5 session.steer with the path in its words: {"status":"queued","text":"look\nCALL vision_analyze {\"image_url\":\"/opt/data/profiles/steerfiles/images/upload_<id>.png\",\"question\":\"what\"}\nREPLY seen\n@image:/opt/data/profiles/steerfiles/images/upload_<id>.png"}
24.5 the session holds: user, assistant(call), tool, user(steer), assistant(call), tool, assistant
24.5 the steer row: display_content: "look\nCALL vision_analyze {\"image_url\":\"/opt/data/profiles/steerfiles/images/upload_<id>.png\",\"question\":\"what\"}\nREPLY seen\n@image:/opt/data/profiles/steerfiles/images/upload_<id>.png"
24.5 vision_analyze of that path: { "success": true, "analysis": "Earlier turns, summarised." }
24.6 a steer with an image during a turn that takes no more Steps: {"status":"queued","text":"and this one\nREPLY the next turn\n@image:/opt/data/profiles/steerfiles/images/upload_<id>.png"}
24.6 turns ended 2; the session holds: user {"presentation":"user"} "go\nDELAY 6\nREPLY the only answer" | assistant | user {"presentation":"user"} "and this one\nREPLY the next turn\n@image:/opt/data/profiles/steerfiles/images/upload_<id>.png" | assistant
24.7 prompt.submit with a staged image during a turn: {"status":"queued"}
24.7 the session then holds: user {"presentation":"user"} "go\nDELAY 3\nCALL terminal {\"command\":\"true\"}\nCALL terminal {\"command\":\"date\"}\nREPLY first" | user {"_queued_prompt":true,"presentation":"user"} "look at this\nDELAY 3\nREPLY second"
24.8 after a Step of the running turn: user {"presentation":"user"} "go\nDELAY 3\nCALL terminal {\"command\":\"true\"}\nCALL terminal {\"command\":\"date\"}\nREPLY first" | user {"_queued_prompt":true,"presentation":"user"} "look at this\nDELAY 3\nREPLY second" | assistant(call) | tool
24.8 once its own turn began: user {"presentation":"user"} "go\nDELAY 3\nCALL terminal {\"command\":\"true\"}\nCALL terminal {\"command\":\"date\"}\nREPLY first" | assistant(call) | tool | assistant(call) | tool | assistant | user {"presentation":"user"} "look at this\nDELAY 3\nREPLY second\n@image:/opt/data/profiles/steerfiles/images/upload_<id>.png"
24.9 two messages waiting: the session holds: user {"presentation":"user"} "go\nDELAY 3\nREPLY first" | user {"_queued_prompt":true,"presentation":"user"} "one more\n\nand another\nREPLY second"
24.9 turns ended 2; the session holds: user {"presentation":"user"} "go\nDELAY 3\nREPLY first" | assistant | user {"presentation":"user"} "one more\n\nand another\nREPLY second" | assistant
24.10 session.interrupt with a message waiting: {"status":"interrupted"}
24.10 turns ended 1; the session holds: user {"presentation":"user"} "go\nDELAY 6\nREPLY first" | user {"_queued_prompt":true,"presentation":"user"} "never read\nREPLY second" | assistant(failed_turn)
24.10 after the next message the session holds: user {"presentation":"user"} "go\nDELAY 6\nREPLY first" | user {"_queued_prompt":true,"presentation":"user"} "never read\nREPLY second" | assistant(failed_turn) | user {"presentation":"user"} "a new one\nREPLY third" | assistant
```

So gtmworks steers an image by its path in the words, and any other file by its copy in the Agent's work folder, and gives
the Engine no `attachments` (`lib/conversation-references.mjs` `prepareAttachments`). Every read of a session puts a marked
row after the reply in progress and never takes it for the message a turn answers (`lib/queued-rows.mjs`), and the messages
one turn answers together end together (`lib/engine/turns/joined.mjs`).

Read in code, not run: a steer that comes while the session is being compacted also answers `queued`, and is kept as a
waiting message, its `attachments` dropped (`tui_gateway/methods_session_interrupt.py` `_queue_correction`). The Engine says
a compaction runs with `status.update` of kind `compacting`, so a steer answered meanwhile is told as the next turn, never
as landed (`lib/engine/turns/steer.mjs`).

## 25. What a person sent, on the row that carries the Engine's line of an Agent's Screen (#5400)

`sh docs/engine-probes/conversation-socket/typed-ask.sh` prints these, run on 2026-12-27 on the pinned image with the fake model.
When an Agent's Screen started or stopped, the Engine tells the Agent with the person's next message. It asks what the session then
holds of that message, for each thing a message can carry.

| Asked | What the Engine answered |
| --- | --- |
| A message of words alone, the Screen up or stopped | The row holds the words alone and no `typed_ask`: the note goes to the model only (25.1, 25.11). |
| A message with an image | The note is the row's last line, after `[Image attached at: …]` and `[screenshot]`, and `display_metadata.typed_ask` holds what was sent, its `@image:` line last (25.2, 25.10). |
| One with the block of copies, an Outside assistant's mark, a link, a linked Conversation or a file too | `typed_ask` holds each as it was sent, and what the Engine wrote of a link or a file it read, as a row's own text does (25.3 to 25.6, 25.8). |
| One whose person wrote a line starting "Bot Screen:" | `typed_ask` holds that line and not the Engine's (25.7). |
| Two such messages the Engine joined into one row | One `typed_ask` for both, with both `@image:` lines (25.9). |
| `session.history` of such a row | Its `text` holds the note, and its `display_metadata` the same `typed_ask` (25.12). |

```
25.1 words alone, the Screen up: content: "look at this"
25.1 words alone, the Screen up: typed_ask: absent
25.2 an image, the Screen up: content: "look at this\n\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[screenshot]\nBot Screen: this profile's own headless desktop is RUNNING on display :20 (you hold it). 'screen N' / ':N' / 'the bot screen' / 'your screen' means THIS screen: GUI apps you launch from the terminal already open there (their DISPLAY is routed to it), and display introspection (xrandr/xdotool/wmctrl) targets it. It is NOT the user's own display."
25.2 an image, the Screen up: typed_ask: "look at this\n@image:/opt/data/profiles/typedask/images/upload_<id>.png"
25.3 an image and the block of its copies: content: "look at this\n\n--- Your copies of the attached files ---\nOpen each attached file at its path below, in your own work folder:\n- /work/typedask/attachments/shot.png\n\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[screenshot]\nBot Screen: this profile's own headless desktop is RUNNING on display :20 (you hold it). 'screen N' / ':N' / 'the bot screen' / 'your screen' means THIS screen: GUI apps you launch from the terminal already open there (their DISPLAY is routed to it), and display introspection (xrandr/xdotool/wmctrl) targets it. It is NOT the user's own display."
25.3 an image and the block of its copies: typed_ask: "look at this\n\n--- Your copies of the attached files ---\nOpen each attached file at its path below, in your own work folder:\n- /work/typedask/attachments/shot.png\n@image:/opt/data/profiles/typedask/images/upload_<id>.png"
25.4 an image behind an Outside assistant's mark: content: "Sent by the assistant Claude through gtmworks.\n\nlook at this\n\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[screenshot]\nBot Screen: this profile's own headless desktop is RUNNING on display :20 (you hold it). 'screen N' / ':N' / 'the bot screen' / 'your screen' means THIS screen: GUI apps you launch from the terminal already open there (their DISPLAY is routed to it), and display introspection (xrandr/xdotool/wmctrl) targets it. It is NOT the user's own display."
25.4 an image behind an Outside assistant's mark: typed_ask: "Sent by the assistant Claude through gtmworks.\n\nlook at this\n@image:/opt/data/profiles/typedask/images/upload_<id>.png"
25.5 an image and a link: content: "@url:https://example.com/page\n\nlook at this\n\n--- Context Warnings ---\n- @url:https://example.com/page: Blocked: URL targets a private or internal network address\n\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[screenshot]\nBot Screen: this profile's own headless desktop is RUNNING on display :20 (you hold it). 'screen N' / ':N' / 'the bot screen' / 'your screen' means THIS screen: GUI apps you launch from the terminal already open there (their DISPLAY is routed to it), and display introspection (xrandr/xdotool/wmctrl) targets it. It is NOT the user's own display."
25.5 an image and a link: typed_ask: "@url:https://example.com/page\n\nlook at this\n\n--- Context Warnings ---\n- @url:https://example.com/page: Blocked: URL targets a private or internal network address\n@image:/opt/data/profiles/typedask/images/upload_<id>.png"
25.6 an image and a linked Conversation: content: "@session:typedask/<id>\n\nlook at this\n\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[screenshot]\nBot Screen: this profile's own headless desktop is RUNNING on display :20 (you hold it). 'screen N' / ':N' / 'the bot screen' / 'your screen' means THIS screen: GUI apps you launch from the terminal already open there (their DISPLAY is routed to it), and display introspection (xrandr/xdotool/wmctrl) targets it. It is NOT the user's own display."
25.6 an image and a linked Conversation: typed_ask: "@session:typedask/<id>\n\nlook at this\n@image:/opt/data/profiles/typedask/images/upload_<id>.png"
25.7 an image, and a line of the person's own like the note's: content: "look\nBot Screen: my own line\n\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[screenshot]\nBot Screen: this profile's own headless desktop is RUNNING on display :20 (you hold it). 'screen N' / ':N' / 'the bot screen' / 'your screen' means THIS screen: GUI apps you launch from the terminal already open there (their DISPLAY is routed to it), and display introspection (xrandr/xdotool/wmctrl) targets it. It is NOT the user's own display."
25.7 an image, and a line of the person's own like the note's: typed_ask: "look\nBot Screen: my own line\n@image:/opt/data/profiles/typedask/images/upload_<id>.png"
25.8 a file and an image: content: "@file:/opt/data/profiles/typedask/attachments/note.txt\n\nread this\n\n--- Attached Context ---\n\n📄 @file:/opt/data/profiles/typedask/attachments/note.txt (2 tokens)\n```\nthe file\n```\n\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[screenshot]\nBot Screen: this profile's own headless desktop is RUNNING on display :20 (you hold it). 'screen N' / ':N' / 'the bot screen' / 'your screen' means THIS screen: GUI apps you launch from the terminal already open there (their DISPLAY is routed to it), and display introspection (xrandr/xdotool/wmctrl) targets it. It is NOT the user's own display."
25.8 a file and an image: typed_ask: "@file:/opt/data/profiles/typedask/attachments/note.txt\n\nread this\n\n--- Attached Context ---\n\n📄 @file:/opt/data/profiles/typedask/attachments/note.txt (2 tokens)\n```\nthe file\n```\n@image:/opt/data/profiles/typedask/images/upload_<id>.png"
25.9 two messages with an image each, that waited while the Screen stopped: the session holds: user {"presentation":"user","typed_ask":"one more\n\nand another\n@image:/opt/data/profiles/typedask/images/upload_<id>.png\n@image:/opt/data/profiles/typedask/images/upload_<id>.png"} "one more\n\nand another\n\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[screenshot]\n[screenshot]\nBot Screen: this profile's own headless desktop is no longer running. Do not refer to 'the bot screen' or route GUI launches at it; GUI apps from the terminal open on the user's own display again."
25.10 an image, the Screen stopped: content: "and this\n\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[screenshot]\nBot Screen: this profile's own headless desktop is no longer running. Do not refer to 'the bot screen' or route GUI launches at it; GUI apps from the terminal open on the user's own display again."
25.10 an image, the Screen stopped: typed_ask: "and this\n@image:/opt/data/profiles/typedask/images/upload_<id>.png"
25.11 words alone, the Screen stopped: content: "and this"
25.11 words alone, the Screen stopped: typed_ask: absent
25.12 the same message in `session.history`: text: "and this\n\n[Image attached at: /opt/data/profiles/typedask/images/upload_<id>.png]\n[screenshot]\nBot Screen: this profile's own headless desktop is no longer running. Do not refer to 'the bot screen' or route GUI launches at it; GUI apps from the terminal open on the user's own display again."
25.12 the same message in `session.history`: its fields: display_metadata, role, row_id, text, timestamp
```

So a person's row with a `typed_ask` is read from it, wherever gtmworks draws the message or sends it again, and a row without one
loses only a note in the Engine's exact words, under an image's line at its end (`lib/sent-ask.mjs`).

Read in code, not run: the Engine drops `typed_ask` when it folds another row's text into this one, and when it takes a secret out of it.

## 26. Sub-agents while they work, and one stopped (#5412)

Asked by `conversation-socket/subagents.sh` (with `subagents.mjs` and `subagents-viewer.py`) on the pinned image, on the
Engine's socket (26) and on a Bot Chat's viewer (26b), the latter also through `team_watch.py`'s own `subagents` and
`stop_subagent`, loaded from the mounted plugin.

| Asked | What the Engine answered |
| --- | --- |
| `subagent.list` after the Turn that sent them ended, and from a socket or viewer that came later | Every working one, with its goal, `started_at`, `tool_count` and `last_tool`; `delegations` holds only those that did not finish (26.2 to 26.4, 26.8, 26b.3). |
| `subagent.interrupt` of a working one | `found: true`, then its `subagent.complete` with status `interrupted`; the others go on (26.6 to 26.8, 26b.6). |
| Of one that ended, of an unknown id, or from another session | `found: false` (26.5, 26.7). |
| On a Bot Chat, a sub-agent's events after its Turn ended | They still reach the viewer, with no `execution_generation` (26b.4, 26b.6). |

```
--- 26. sub-agents while they work, on the socket
26.1 subagent.list {session_id} with no sub-agent: {"subagents":[],"delegations":[]}
26.2 subagent.list with two working, after the dispatching Turn ended, holds: delegations, subagents
26.2 its rows: {accepting_steer true; child_session_id <id>; delegation_id <id>; depth 0; goal "keep going 08eb9b2f DELAY 12 CALL skills_list {\"category\":\"none\"} REPLY first done"; last_tool null; model string; parent_id null; started_at <epoch seconds>; status "running"; subagent_id <id>; tool_count 0} {accepting_steer true; child_session_id <id>; delegation_id <id>; depth 0; goal "stop me a1c92fe6 DELAY 45 CALL skills_list {\"category\":\"none\"} REPLY second done"; last_tool null; model string; parent_id null; started_at <epoch seconds>; status "running"; subagent_id <id>; tool_count 0}
26.3 the row once it made a Step: tool_count 1; last_tool "skills_list"; status running
26.4 subagent.list on a socket that resumed the session names: 2 working
26.5 subagent.interrupt of it from another session: {"found":false,"subagent_id":"<id>"}
26.5 subagent.interrupt of an unknown id: {"found":false,"subagent_id":"<id>"}
26.6 subagent.interrupt {session_id, subagent_id} of a working one: {"found":true,"subagent_id":"<id>"}
26.6 the events of it that follow: subagent.complete
26.6 its subagent.complete: status interrupted; within 10 s; holds api_calls, child_session_id, delegation_id, depth, duration_seconds, goal, input_tokens, model, output_tokens, reasoning_tokens, status, subagent_id, summary, task_count, task_index, text, tool_count, toolsets; duration_seconds number
26.7 subagent.list after it names: 1 working: keep (running); delegations []
26.7 subagent.interrupt of the one that ended: {"found":false,"subagent_id":"<id>"}
26.8 the other one goes on and ends: status completed; summary "first done"
26.8 subagent.list once every one ended: 0 working; delegations ["completed_at, delegation_id, dispatched_at, error, goal, status, task_index"]
--- 26b. sub-agents while they work, on a Bot Chat
26b.1 the viewer is sent subagent.start of each, its execution_generation: the Turn's
26b.1 its payload holds: child_session_id, delegation_id, depth, goal, model, subagent_id, task_count, task_index, text, tool_count, toolsets
26b.2 subagent.list on the viewer after the dispatching Turn ended holds: delegations, subagents; rows 2
26b.2 its rows: {accepting_steer true; child_session_id <id>; delegation_id <id>; depth 0; goal "keep going 14d68b67 DELAY 15 CALL skills_list {\"category\":\"none\"} REPLY first done"; last_tool null; model string; parent_id null; started_at <epoch seconds>; status "running"; subagent_id <id>; tool_count 0} {accepting_steer true; child_session_id <id>; delegation_id <id>; depth 0; goal "stop me b66e80d4 DELAY 60 CALL skills_list {\"category\":\"none\"} REPLY second done"; last_tool null; model string; parent_id null; started_at <epoch seconds>; status "running"; subagent_id <id>; tool_count 0}
26b.3 a viewer that attaches while they work (running: false), subagent.list names 2 working
26b.3 its session.events.since from 0 holds: subagent frames: subagent.spawn_requested, subagent.start, subagent.thinking; snapshot_required false
26b.4 a Step made after the dispatching Turn ended comes with execution_generation: none
26b.4 that subagent.tool's payload holds: child_session_id, delegation_id, depth, goal, model, subagent_id, task_count, task_index, text, tool_count, tool_name, tool_preview, toolsets
26b.4 the plugin route's `subagents` on that viewer: rows 2, each holding goal, last_tool, started_at, subagent_id, tool_count
26b.4 the plugin route's `stop_subagent` of an unknown id: {"found":false}
26b.5 subagent.interrupt of an unknown id: {"found":false,"subagent_id":"<id>"}
26b.6 the plugin route's `stop_subagent` of a working one, by the second viewer: {"found":true}
26b.6 the first viewer is sent its subagent.complete: status interrupted, execution_generation none
26b.6 subagent.interrupt of it again: {"found":false,"subagent_id":"<id>"}
26b.7 subagent.list once every one ended: 0 working
```

## 27. A session longer than one frame (#5444)

gtmworks drops a frame over 4 MB, so an answer that carries a long session's whole transcript never arrives. Asked on
2026-12-28 by `conversation-socket/long.sh` (with `long.mjs`) on the pinned image, through gtmworks's own code: an imported
session of 240 messages whose text is longer than a frame, opened, branched, regenerated and rerun.

| Asked | What the Engine answered |
| --- | --- |
| `session.history` | The whole transcript in one answer, too long for a frame (27.2). |
| `session.branch_whole` with a `count` | Error `4000`: it takes no `count`, it copies the whole session (27.3). |
| `session.branch` with a `count`, then `session.branch_whole` with the same `idempotency_key` | The first makes the branch, its answer too long to arrive; the second answers that same branch without its messages, and makes no other (27.4). |
| `prompt.submit` cut at a row found in the stored session's pages (`session-messages`) | The Turn starts, for the newest message, one in the middle and the first (27.5, 27.7, 27.8). |

The Engine compacts a session this long as a Turn of it runs, so 27.7 and 27.8 have a session of their own.

```
--- 27. a session longer than one frame
27.1 its transcript is longer than a frame: true
27.1 opened: open
27.2 session.history: answer too long, frames dropped: 1
27.3 session.branch_whole with a count: error 4000: invalid params for session.branch_whole: count: Extra inputs are not permitted
27.4 a branch at 230 of its 240 messages, gtmworks's own: branched, count 230, frames dropped: 2
27.4 asked again is the same session: true
27.4 it holds: 230 messages, the last "229 a long reply"
27.5 Regenerate of its newest message: started
27.5 the session ends with: user "REPLY regenerated", assistant "regenerated"
27.6 a message sent while a Turn ran is: queued; the message it is known by holds "REPLY second"
27.7 Regenerate of a message that is not the newest: missing
27.7 Rerun of "Message 10": started
27.7 the person's messages are now: 11, the last "REPLY from there"
27.8 Rerun of the first, "Message 0": started
27.8 the person's messages are now: "REPLY from the start"
```
