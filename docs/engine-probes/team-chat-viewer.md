# Where are a team chat turn's live Steps and its Stop? (team chat grill, 2026-11-30)

**On the chat's own event stream, which only a viewer attached to the Engine's gateway is sent.** gtmworks carries a
person's message into a team chat as a Run and reads that Run. The Engine runs the turn in the Bot Chat's own queue and
publishes every Step of it on the session's event stream; the Run is told only how the turn ended. Hermes Desktop shows
live Steps and Stop in a Bot's Bot Chat on the same pinned Engine because it is attached to that stream as a viewer.
gtmworks is not attached to it, so its team chat shows nothing until the reply lands and cannot stop a turn (ADR 0037
item 7). It is one missing connection, and it is the same one a question or a permission request in a team chat needs
(`bot-mode.md`, question 7, #1052).

| Part | Verdict | Why |
| --- | --- | --- |
| Live Steps in a team chat | **there, for a viewer** | A viewer on the gateway's socket is sent `message.start`, `agent.step`, `tool.generating`, `tool.start`, `tool.complete`, `message.delta` and `message.complete` as they happen, for a turn started on the Run API. That Run's own stream carries only `run.completed` (question 1). |
| Stop in a team chat | **there, for a viewer** | The viewer's `session.interrupt`, with the turn's execution generation, ends the turn within a second: the Run reads `cancelled` and the reply never arrives. The Run's own `/stop` only ends the Run while the turn finishes (question 2; `bot-mode.md`, question 2). |
| Leaving the chat and coming back | **nothing is lost** | A turn runs with no viewer attached. A viewer that attaches mid-turn reads `running: true` and is sent every Step from then on (question 3). The Steps before it attached are in the session, where gtmworks already reads a turn. |
| Commands and Skills ("/") in a team chat | **there, on the route** | `command.dispatch` runs Skills and most commands on a Bot Chat, and answers `unsupported_command` for the rest (question 6). |
| A goal and a loop in a team chat | **there, on the route** | Each is set with its command and begins its next Turn with nobody writing. The route's `control` call reads and acts on both, and every viewer is sent `session.control.update` (question 7). |
| The way in from gtmworks | **one viewer inside the Engine** | The gateway's own listener is on loopback inside the Engine's container. Hermes's own door for a client on another machine is its Webapp, which is that listener bound where others reach it; it is behind a person's sign-in and refuses the Engine's key (question 4). A process inside the Engine reaches the gateway with the Engine's own client, as Hermes's own dashboard does. |

Measured on 2026-11-30 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`. The Engine runs with
the install's managed configuration mounted where the template mounts it. The probe starts each turn as gtmworks does,
with `POST /p/<profile>/v1/runs {input, session_id: <Bot Chat>}` on the Run API, and watches the same chat as the Desktop
does: `viewer.py` runs inside the Engine's container, attaches through the Engine's own client
(`hermes_cli/gateway_client.py`, `connect_gateway`), calls `session.resume` and prints every frame it is sent.

Run it again with `sh docs/engine-probes/team-chat-viewer/run.sh` (about eight minutes). It stands up the throwaway Engine
of `docs/engine-probes/engine-stack/` (#823), runs `team-chat-viewer/probe.mjs`, prints the lines in section 4 and
removes everything it made. An answer other than the recorded one exits non-zero. On a rootless Docker run it as
`STACK_PUBLISH=1 STACK_INTERNAL=0 sh docs/engine-probes/team-chat-viewer/run.sh`.

# 1. What the Engine answered

Profile `alpha` is marked as a Bot and its Bot Chat is made as `lib/engine/bot-chat.mjs` makes it.

| Question | What was asked | Answer |
| --- | --- | --- |
| 1. Live Steps | A viewer attached to alpha's Bot Chat (`session.resume {session_id, omit_messages: true}`); then a Run in that chat whose model waits 2 s, calls `skills_list` and replies; the Run's own `GET …/events` read beside it | **The viewer is sent the turn as it happens; the Run is not.** The Run's event stream: `["run.completed"]`. The viewer's frames, in order: `session.info`, `message.start`, `agent.step`, `thinking.delta`, `tool.generating`, `message.delta`, `tool.start`, `tool.complete`, `agent.step`, `session.usage`, `message.delta`, `message.complete`. `tool.start` names the tool, its call id and its arguments (`{"name": "skills_list", "tool_call_id": "call_0_skills_list", "args": {}}`); `tool.complete` adds the result and `is_error`; `message.delta` carries the reply's text as it is written; `message.complete` carries the whole reply and `outcome: completed`. Every turn frame carries the turn's `execution_generation`, its `admission_id` and a sequence number. |
| 2. Stop | A viewer attached; a Run whose model takes 20 s; two seconds after the turn's first frame the viewer sends `session.interrupt {session_id, execution_generation}` | **The turn stops.** The interrupt answered the session's handle. The viewer was sent `agent.print` "⚡ Interrupted during API call." and `message.complete` with `outcome: cancelled`. The Run ended `cancelled` 3.1 s after it started. 22 s later, past the model's 20 s, the chat held the person's message and one assistant message, the Engine's own "Your request was not processed. Send it again if you still want me to carry it out."; the reply the model would have given never arrived. |
| 3. A viewer that arrives mid-turn | A Run whose model waits 6 s, calls `skills_list` and replies, with no viewer attached; a viewer attaches 2.5 s in | **It joins the turn.** Its `session.resume` read `running: true`, the turn's `execution_generation` and the stream's `last_sequence`. It was then sent `tool.generating`, `tool.start`, `tool.complete`, `agent.step`, `message.delta` and `message.complete`. The Run ended `completed`, as with no viewer. |
| 4. The way in from outside | The Engine's listening sockets, read inside its container; then `webapp: {enabled: true, host: 0.0.0.0, port: 9120}` written to its `config.yaml` and the Engine restarted; then, from another container on the Engine's network, `GET /api/profiles` and `/api/ws?token=` on port 9120 with the Engine's key and with the Webapp's own stored browser credential (`webapp/session-token`) | **Loopback by default; a person's sign-in when opened.** Before: the Run API on `:8642` and the management listener on `:9119` at the network's address, and the gateway's own listener on `127.0.0.1` at a port the Engine picks. With the Webapp on, that listener is `0.0.0.0:9120`. `GET /api/profiles` there answered 401 `{"error": "session_expired", …, "login_url": "/login"}` for both credentials, and `/api/ws?token=` refused both. |
| 5. gtmworks's own way in | The plugin's `team-chat-watch` route on the management listener (#2081), called with the Engine's key and a profile name: with a wrong key, with a profile the Engine does not hold, with a name that is no profile id and with a profile that has no Bot Chat; then with alpha while a Run is started in its chat, sending the route two calls (`session.interrupt`, and `session.resume` of another session) | **The route is the viewer, and names no method.** The first three never open (the Engine answers an unknown profile 404 and a bad name 400 before the route; a wrong key is closed before the route accepts). A profile with no Bot Chat opens and is closed 4004 `no_chat` with no frame. For alpha the route sends `watch.attached` with the session's state, then the chat's own frames (`message.start`, `agent.step`, `tool.start` with its `tool_call_id`, `tool.complete`, `message.delta`, `message.complete` with `outcome: completed`) and no other session's; both calls are answered `method_not_named`. A route that attaches 2.5 s into a turn is told `running: true, replayed: true` and is sent the running turn from its first frame (`message.start`) to its end, all of one `execution_generation`: the route reads the stream with `session.events.since` and the resume's `replay_epoch` (without it the Engine answers `snapshot_required` and no frame, `gateway/session_events.py`), and drops the frames of earlier turns, which the stream holds. |
| 6. "/" in the Team chat | The route's `command` call (#4476), which runs the Engine's `command.dispatch` on the profile's own Bot Chat: a Skill, `/version`, `/plan` and `/learn`; every command `lib/engine-commands.mjs` says fits a Team chat and every one it leaves out as refused; a call that names a session, a method or a malformed name; and `/plan`, a Skill and `/version` while a turn runs. The catalogue read again after a Skill is added | **Most of "/" works on a Bot Chat.** A Skill, `/plan` and `/learn` answer a message to send (`type: skill` or `send`), the others words (`exec`), and nothing is sent by running them. `/history`, `/stop`, `/bg`, `/btw`, `/agents`, `/journey`, `/config`, `/reload`, `/logs`, `/platforms pause`, `/skills search` and `/suggestions catalog` answer `unsupported_command`. A command's words go to its caller alone: another viewer of the chat is sent none of them and the session keeps none. While a turn runs a Skill and `/version` still answer, and `/plan` answers "⏳ Agent is running" as its words. The Skill added is in the catalogue with no restart, after a few reads a second apart: until then the Engine answers the list it holds and reads the disk behind that answer. |
| 7. A goal and a loop in the Team chat | `/goal` and `/loop` set through the route's `command` call (#5069), with two viewers on the chat; the route's `control` call to read what stands and to do each of `goal.pause`, `goal.resume`, `goal.clear`, `loop.pause`, `loop.resume` and `loop.stop`, `goal.clear` for a goal set at another moment (`created_at`); then an action not named, a session and a method; the route's `interrupt` during a goal's Turn and during a loop's run, and a viewer's own `session.interrupt` in a loop's run, with nothing of gtmworks's round it; a goal paused and resumed by its typed command; a Member's Run while the goal is worked on; a goal with a completion contract, a loop with `--until`, and a loop while a goal is active | **Both work on a Bot Chat, and a Stop holds both.** The goal's next Turn and the loop's run begin with nobody writing. The message that begins one is a `user` row of the Engine's: `[Continuing toward your standing goal]` (a contract changes nothing of that line) or `[/loop wakeup #1, every 30s]`, `internal_notification`, its `message.start` naming nothing but a `turn_id`; one a Resume began is `hidden`. **What a Stop does:** `session.interrupt` with `hold_queue: false` pauses the goal by itself ("Interrupted by user. Use /goal resume to continue.") and leaves a loop active, which the viewer's own interrupt in a run shows, so the route pauses the loop beside it: no Turn began in 8 s after a goal's and none in 40 s after a loop's of 30 s. `goal.resume` on the gateway answers a message to send and begins nothing itself, so the route sends it; a typed `/goal resume` is answered with words to show and its Turn begins the same way. A Member's message sent meanwhile is answered and the goal goes on after it. A loop behind an active goal reads `deferred_by_goal`. Both say when they were set (`created_at`), which names them, so an act for one that another took the place of is refused `replaced` and does nothing. The second viewer is sent every change, whoever made it. |

# 2. The source behind each answer

All paths are in the pinned image, under `/opt/hermes`.

- **Why the Run carries only its end.** A Run whose session is the Bot Chat is admitted to that chat's queue and then
  driven by the queue's receipt alone (`gateway/platforms/api_server_runs.py:1011`, `_execute_run_via_live_owner`): "The
  receipt is the only truth about the turn … `/stop` cannot reach the owner's turn". It publishes `run.<status>` and
  nothing else. An ordinary Run publishes its Steps on the Run itself (`:1072`, `_run_event(run_id, "message.delta", …)`).
- **Where the Steps go instead.** The turn's runner publishes each Step as an execution event on the session
  (`gateway/run_turn_runner.py:208`, `_publish_execution` → `authority.publish_execution`): `tool.start` and
  `tool.complete` in `gateway/run_turn_progress.py:855`, `message.delta` in `gateway/run_turn_runner.py:308`. For a turn
  of a local session, which a Bot Chat is, the runner also installs the viewer's sinks
  (`gateway/run_turn_runner.py:1354`, `local_viewer_events.wire`): `tool.generating`, `thinking.delta`, `agent.print`
  (`gateway/local_viewer_events.py:35–58`). The module's own account: "Turn events a local viewer (the classic CLI, TUI,
  Desktop) reads from the canonical stream."
- **Who is sent them.** A client that calls `session.resume` on the gateway's socket is attached to the session and
  subscribed to its stream (`gateway/session_controls.py:615`, `resume` → `authority.attach`; the reply carries
  `running`, `execution_generation`, `last_sequence`, `subscription_id`, `prompts`). `session.events.since` reads the
  stream again from a sequence number (`:239`).
- **Stop.** `session.interrupt` (`gateway/session_controls.py:909`) → `SessionAuthority.interrupt`
  (`gateway/session_authority.py:934`): it needs the `session:control` capability and the turn's own generation
  (`stale_generation` otherwise), and interrupts the agent that runs the turn.
- **The same viewer answers a prompt.** A question or a flagged command of a Bot Chat turn waits only when a subscriber
  holds `session:respond` (`gateway/session_local.py:114`, `_unanswerable_clarify`), and is answered with
  `clarify.respond` and `approval.respond` on the same socket (`gateway/session_controls.py:931`, `:937`). Measured in
  `bot-mode.md`, questions 7b to 7e.
- **The management listener is not that viewer.** It is the standalone dashboard, a process of its own
  (`/opt/hermes/docker/s6-rc.d/dashboard/run`), with no session authority (`bot-mode.md`, question 7f). When that process
  takes a prompt for a chat the gateway owns, it forwards the prompt to the owner and relays back two frames only: "Not
  its deltas" (`tui_gateway/owner_forward.py:44`, `_RELAYED = {"message.start", "message.complete"}`).
- **The gateway's own listener.** "The native session WebSocket (ticketed `/api/ws` — every local CLI/TUI/Desktop
  session)" (`gateway/run_api.py:1–14`). It binds `127.0.0.1` at an ephemeral port unless the Webapp is on
  (`gateway/webapp_listener.py:47`, `WebappSettings.bind`). A local client's ticket is minted on the owner-only control
  socket (`hermes_cli/gateway_client.py:273`, `_session_ticket`).
- **Hermes's own remote door.** `webapp.enabled` binds that listener to `webapp.host`/`webapp.port`, and the host may
  only be a loopback name or a wildcard (`gateway/webapp_listener.py:1–15`, `:106`). A wildcard bind "is gated by
  dashboard sign-in like any non-loopback listener". Behind that gate a socket opens with a signed-in browser's one-use
  ticket or a signed-in user's access token, and "the legacy in-process `_SESSION_TOKEN` is rejected in gated mode"
  (`hermes_cli/web_server_chat.py:204–227`). The sign-in is a person's: a password or an OAuth provider
  (`docker/s6-rc.d/dashboard/run:31–36`). This last part was read, not run: the probe measured the refusal of the two
  standing credentials a server could hold, not a signed-in session.
- **A process inside the Engine reaching the gateway.** Hermes's own standalone dashboard does it for a session edit: it
  discovers the gateway that serves the profile and dials it with `connect_gateway` (`hermes_cli/web_server_sessions.py:252`,
  `_mutate_via_gateway_owner`). gtmworks's plugin route is mounted in that same dashboard process
  (`lib/engine/gtmworks-plugin/dashboard/plugin_api.py`), and `viewer.py` is that same client, run as the Engine's user.

# 3. What this means

- **One connection gives the team chat everything Hermes Desktop's Bot Chat has.** A viewer attached to the chat is sent
  the Steps, may stop the turn, and is the viewer a question or a permission request waits for. ADR 0037 item 7 ("no
  live steps and no Stop … asked of Hermes's maintainers") rested on reading the Run's stream; nothing needs asking of
  the maintainers.
- **The viewer is gtmworks's plugin, inside the Engine.** It is the fallback #1052 named and left undecided. The
  alternative, Hermes's Webapp, needs a wildcard bind on the Engine, which the sandbox's network would reach
  (`scripts/engine-template.yml`, #390), a second listener and a person's sign-in kept by a server. The plugin needs one
  route on the listener gtmworks already speaks to, behind the Engine's key, and Hermes's own client. It leans on
  Engine internals (`hermes_cli.gateway_client`, `hermes_cli.gateway_runtime`), so each bump of the Engine pin runs this
  probe again (ADR 0039's accepted limit).
- **gtmworks still starts the turn on the Run API.** The Run's `delivery_id` is what links a message to the Member who
  wrote it (ADR 0037 item 2). The viewer adds the watching, the Stop and the answers; it does not replace the send.
- **With nobody on the chat there is no viewer.** A turn runs the same and its reply is read from the session, as today;
  a question is declined at once and a flagged command waits the Engine's window and is refused (`bot-mode.md`, 7a and
  7c). A Member who opens the chat mid-turn joins it.
- **A stopped turn leaves the Engine's own line** in the chat, "Your request was not processed. Send it again if you
  still want me to carry it out.", stored as the Agent's message.
- **"/" in the Team chat runs on the same route (#4476, ADR 0090).** The Bot Chat runs Skills and the commands gtmworks lists there, so
  nothing moves off the gateway's channel. A message a command answers goes as a Run, as every message of the chat does. What the
  Engine refuses on a Bot Chat is left out of the list, and question 6 fails when the two part.
- **A goal and a loop fit the Team chat (#5069, ADR 0097).** The route reads and ends them, so the chat shows both on a shelf. gtmworks knows the
  Engine's own messages by their first line, which question 7 fails on when it changes.
- **A loop whose words start with "/" does nothing on a Bot Chat.** The Engine makes such a loop's words themselves the message of each run
  (`hermes_cli/loops.py`), and on a Bot Chat the run is counted and no Turn begins (seen on this image, outside the recorded run). It is
  Hermes's own; nothing here works round it.
- **Not asked here.** What a second viewer on the same chat is sent, and a plugin route that holds the connection open
  for a browser, are the build's to prove on the fake Engine and on this stack.

# 4. The run

The run on Hermes v1.1.0, of 2026-12-26 (#5069), which added question 7; the first on this release was of 2026-12-24 (#4864). Every question a Team chat stands on is answered as v0.23.0 did. The one
that changed is Hermes's Webapp, which no Engine of an install turns on: its listener now takes the Engine's own key, as the
management listener does, and still refuses its own stored browser credential.

```
engine image: nousresearch/hermes-agent:v1.1.0 (nousresearch/hermes-agent@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e)
run api: http://172.29.56.10:8642/health 200
management: http://172.29.56.10:9119/api/profiles 200
env file: /tmp/gtmworks-engine-stack/team-chat-viewer.env
engine nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e
alpha's Bot Chat: local-2e426a03df69ae2ae2502c803c1c31264fe2f2ce3d21a3f40e6b6d2f2778914f
question 1: the viewer attached (running false, prompts []); the Run ended completed
question 1: the Run's own event stream: ["run.completed"]
question 1: the viewer was sent 24 frames: gateway.ready, session.info, message.start, session.info, model_catalog.changed, agent.step, thinking.delta, platforms.changed, thinking.delta, tool.generating, thinking.delta, tool.start, tool.complete, agent.step, session.usage, thinking.delta×2, message.delta, thinking.delta, session.usage, session.info, message.complete, session.info, platforms.changed
question 1: its tool.start names {"name":"skills_list","tool_call_id":"call_0_skills_list","args":{}}; its message.complete carries {"text":"the skills are listed 214332aa","outcome":"completed"}
YES question 1-live-steps: a viewer on the gateway's socket is sent a Bot Chat turn's Steps as they happen (message.start, agent.step, tool.generating, tool.start, tool.complete, message.delta, message.complete), for a turn started on the Run API, while that Run's own stream carries only run.completed
question 2: the viewer's session.interrupt, sent with the turn's execution generation 2, answered {"execution_state":"running"}
question 2: the Run ended cancelled after 2.3 s (its model was to take 20 s); the viewer's frames: gateway.ready, session.info, message.start, session.info, agent.step, thinking.delta×2, agent.print, session.usage, session.info, message.complete, session.info, platforms.changed×2
question 2: its message.complete: {"text":"Operation interrupted: waiting for model response (2.1s elapsed).","outcome":"cancelled"}
question 2: 22 s later, past the model's 20 s, the chat holds 2 new messages: ["user:Message from Mona: a long job 1484b1dc.","assistant:Your request was not processed. Send it again if you still want me to carry it out."]
YES question 2-stop: the viewer's session.interrupt stops a Bot Chat turn started on the Run API: the turn ends within a second, its Run reads cancelled, and the reply the model would have given never arrives (the Run's own /stop only ends the Run while the turn finishes: docs/engine-probes/bot-mode.md, question 2)
question 3: a viewer attaching 2.5 s into a turn read running true, generation 3, last_sequence 36; the Run ended completed
question 3: it was then sent 18 frames: gateway.ready, thinking.delta, tool.generating, thinking.delta, tool.start, tool.complete, agent.step, session.usage, thinking.delta, platforms.changed, thinking.delta, message.delta, thinking.delta, session.usage, session.info, message.complete, session.info, platforms.changed
YES question 3-late-viewer: a turn does not depend on a viewer: it runs with none attached, a viewer that attaches mid-turn reads running true and is sent every Step from then on, and the turn ends the same
question 5: a wrong key never opened; a profile the Engine does not hold never opened (the Engine's own 404 before the route); a name that is no profile id never opened (its 400); a profile with no Bot Chat opened and was closed 4004 "no_chat" with 0 frames
question 5: the route sent watch.attached {"running":false,"execution_generation":3,"last_sequence":51,"prompts":[],"replayed":false,"session":"local-2e426a03df69ae2ae2502c803c1c31264fe2f2ce3d21a3f40e6b6d2f2778914f"}, then 22 frames: watch.attached, session.info, message.start, session.info, agent.step, thinking.delta×2, tool.generating, thinking.delta, tool.start, tool.complete, agent.step, session.usage, thinking.delta×2, message.delta, thinking.delta, session.usage, session.info, message.complete, session.info
question 5: its tool.start carries {"tool_call_id":"call_0_skills_list_d3","name":"skills_list","seq":"number","generation":"number"}; its message.complete {"text":"the skills are listed 189bf063","outcome":"completed"}; the Run ended completed
question 5: a call to session.interrupt was answered "method_not_named" and one to session.resume of another session "method_not_named"
question 5: a route attaching 2.5 s into a turn was told {"running":true,"execution_generation":5,"last_sequence":76,"prompts":[],"replayed":true,"session":"local-2e426a03df69ae2ae2502c803c1c31264fe2f2ce3d21a3f40e6b6d2f2778914f"}, then 24 frames: watch.attached, session.info×5, message.start, session.info, agent.step, thinking.delta×2, tool.generating, thinking.delta, tool.start, tool.complete, agent.step, session.usage, thinking.delta×2, message.delta, thinking.delta, session.usage, session.info, message.complete, session.info; the generations of its frames: [5]; the Run ended completed
YES question 5-route: gtmworks's plugin route attaches to a profile's Bot Chat as the Engine's own viewer: it never accepts a wrong key, a profile the Engine does not hold or a name that is no profile id (the Engine's own gate answers those before the route), closes a profile with no Bot Chat with 4004 no_chat and no frame, sends watch.attached and then the chat's own frames (tool.start with its call id, tool.complete, message.delta, message.complete with its outcome) and no other session's, and answers any method a caller sends, and a session a caller names, with method_not_named; attached mid-turn it replays the running turn from its first frame and no earlier turn's
question 6: the catalogue answers 125 names; a Skill added since is in it with no restart, at read 4, a second apart
question 6: a Skill answered send; /version {"type":"exec","output":"Hermes Agent v1.1.0 (2026.9.24) · upstream 064c0c9d"}; /plan send; /learn send
question 6: what each message is drawn as: ["/probe-team-skill-6c179b1e for March","/plan the launch week","/learn how we write a caption","/learn"]
question 6: the commands that fit a Team chat: /goal output; /refine output; /loop output; /plan send; /context output; /personality output; /autoprune output; /whoami output; /profile output; /help output; /platforms output; /version output; /memory output; /bundles output; /learn send; /cron output; /blueprint output; /curator output
question 6: the ones left out because the Engine refuses them there: /history refused unsupported_command; /stop refused unsupported_command; /bg refused unsupported_command; /btw refused unsupported_command; /agents refused unsupported_command; /journey refused unsupported_command; /config refused unsupported_command; /reload refused unsupported_command; /logs refused unsupported_command; /platforms pause refused unsupported_command; /platforms resume refused unsupported_command; /skills search refused unsupported_command; /suggestions catalog refused unsupported_command; /suggestions accept refused unsupported_command
question 6: /version run beside another viewer: 0 of its 2 frames hold the answer, and the session has 0 new messages
question 6: a caller that names a session is answered refused 4004 params; one that names a method as the command refused 4001 unsupported_command; a malformed name refused 4004 name
question 6: while a turn runs, /plan answered {"type":"exec","output":"⏳ Agent is running — `/plan` can't run mid-turn. Wait for the current response or `/stop` first."}; the Skill send; /version output; the turn ended completed
YES question 6-commands: the route's command call runs a Skill, a command that answers words and one that writes a message on the profile's own Bot Chat; every command the gate says fits is answered there and every one it leaves out as refused is refused; a command's words go to its caller alone, no other viewer and not the session; a caller that names a session, a method or a malformed name is refused; while a turn runs a Skill still answers its message and /plan answers that the Agent is running
question 7: with nothing set the route reads {"goal":null,"loop":null}
question 7: a goal's second Turn began with nobody writing; the goal reads {"title":"write the launch copy 81d86c86","status":"active","turns_used":1,"max_turns":20,"contract":{"outcome":"","verification":"","constraints":"","boundaries":"","stop_when":""},"subgoals":[],"gates":[],"created_at":1798308781.0707138,"updated_at":1798308786.250931,"last_verdict":"continue","last_reason":"There is more to do."}
question 7: its message.start carries {"turn_id":"06c79726127c4b0c947d8c6b9db37daa"}; the message the Engine wrote is stored as {"first":"[Continuing toward your standing goal]","display_kind":"internal_notification","display_metadata":{"gateway_input_owner":"6105b180-435f-5ef0-a792-77fbdaa75ac2","presentation":"user"}}
question 7: a Stop in the goal's Turn answered {"execution_state":"running"}; 8 s later 0 Turns had begun and the goal reads paused (Interrupted by user. Use /goal resume to continue.)
question 7: goal.resume read active, and a Turn began; its message is stored as {"first":"[Continuing toward your standing goal]","display_kind":"hidden","display_metadata":{"gateway_input_owner":"d3a542f7-5185-5588-a421-9c406a99a751","submission_id":"gtmworks-goal-ea4f2e6d1d464bc3a5ae1507eddf4e2f"}}
question 7: a Member's message sent meanwhile ended completed and was answered true; the goal then reads active, Turn 3 of 20
question 7: a typed /goal pause reads paused; a typed /goal resume answered {"state":"output","output":"▶ Goal resumed: write the launch copy 81d86c86\nContinuing now — I'll take the next step right away.\n17 more turns before it pauses again."}, reads active, and a Turn began; its message is stored as {"first":"[Continuing toward your standing goal]","display_kind":"hidden","display_metadata":{"gateway_input_owner":"d9def506-2b86-5c75-b62b-871755bc8e70","submission_id":"gtmworks-goal-17e9634106d841889dfafbc1456b6efc"}}
question 7: goal.clear for a goal set at another moment answered {"code":4004,"message":"replaced"}, and the goal reads active
question 7: goal.pause reads paused; goal.clear reads null
question 7: a goal with a completion contract reads {"outcome":"","verification":"the page answers 200","constraints":"","boundaries":"one page only","stop_when":""}; the message the Engine wrote is stored as {"first":"[Continuing toward your standing goal]","display_kind":"internal_notification","display_metadata":{"gateway_input_owner":"59672506-d020-5e74-a585-226813f146ea","presentation":"user"}}
question 7: /loop answered "↻ Loop set (every 30s): count the visitors 806e5b53"; the loop reads {"prompt":"count the visitors 806e5b53\nDELAY 6","status":"active","mode":"interval","interval_seconds":30,"current_delay":30,"times":5,"until":"","max_ticks":100,"ticks_fired":1,"created_at":1798308822.247694,"last_fired_at":1798308825.4407916,"next_due_at":1798308861.6179783,"awaiting_response":false,"deferred_by_goal":false}
question 7: the message the Engine wrote for its run is stored as {"first":"[/loop wakeup #1, every 30s]","display_kind":"internal_notification","display_metadata":{"gateway_input_owner":"33eab06a-cbd5-586a-b009-5a375d3d510b","presentation":"user"}}
question 7: the Engine's own session.interrupt in a loop's run answered {"execution_state":"running"}, and the loop then reads active
question 7: loop.pause reads paused, loop.resume active; after a Stop in a run, 40 s later (its interval is 30 s) 0 Turns had begun and the loop reads paused
question 7: loop.stop reads null; a loop with a stop condition reads until "the page is live", stored as {"first":"[/loop wakeup #1, every 30s]","display_kind":"internal_notification","display_metadata":{"gateway_input_owner":"44c835e2-12b2-59cd-b170-acc7d655ea6e","presentation":"user"}}; while a goal is active it reads deferred_by_goal true
question 7: an action not named, a session, a method and no action's name are answered ["action","action","params","params","action"]
question 7: the second viewer was sent 33 session.control.update frames, the first with ["goal","loop","heartbeat","revision","updated_at"], and told ["goal active","goal paused","goal null","loop active","loop paused","loop null"]
YES question 7-goal-loop: a goal and a loop set on a Bot Chat begin their next Turn with nobody writing; the route's control call reads both and runs each of the six actions, and refuses any other, a session or a method; every change reaches a second viewer as session.control.update; a Stop through the route pauses the goal (the Engine, told hold_queue false) and the loop (the route), and no Turn begins until Resume; a Member's message meanwhile is answered and the goal goes on after it
question 4: the Engine listens on ["127.0.0.11:33475","172.29.56.10:8642","172.29.56.10:8644","172.29.56.10:9119","127.0.0.1:35361"] (the Run API on 8642 and the management listener on 9119 at the network's address; the gateway's own listener on loopback)
question 4: with webapp.enabled on a wildcard bind the gateway's listener is 0.0.0.0:9120; GET /api/profiles there with the Engine's key answered 200 {"profiles":[{"name":"default","path":"/opt/data","is_default":true,"model":"fake-model","provider":"custom","has_env":true,"skill_count":0,"gateway_running":tr; with the Webapp's own stored browser credential 401
question 4: /api/ws?token= on that listener: the Engine's key opened, the stored browser credential refused
YES question 4-webapp-gate: the gateway's own listener is on loopback unless Hermes's Webapp is turned on, and a Webapp bound where another container reaches it takes the Engine's own key on REST and on /api/ws, as the management listener does (since v1.1.0; v0.23.0 refused it), and refuses its own stored browser credential on both. No Engine of an install turns it on

VERDICT live Steps in a team chat: there, for a viewer — the Engine sends a Bot Chat turn's Steps on the session's own event stream, to a viewer attached on the gateway's socket, and nothing of them on the Run that carried the message. gtmworks reads the Run, so it sees only the end.
VERDICT Stop in a team chat: there, for a viewer — session.interrupt on the gateway's socket stops the turn; the Run's own /stop cannot.
VERDICT leaving and coming back: nothing is lost — the turn runs with no viewer, and a viewer that attaches mid-turn is sent the rest.
VERDICT the route: gtmworks's plugin route is the viewer inside the Engine — it takes a profile name and the Engine's key, relays the chat's own frames and names no method a caller may call.
VERDICT "/" in a team chat: there, on the route — a Skill and the commands that fit run on the profile's own chat; what the Engine refuses on a Bot Chat is refused by its own word, and left out of the list.
VERDICT a goal and a loop in a team chat: there, on the route — they begin their Turns by themselves, every viewer is told of each change, and a Stop holds both until someone resumes.
VERDICT the way in: one viewer inside the Engine — the gateway's socket is local to the Engine, and Hermes's own remote door (the Webapp) is a person's sign-in, not a server's key. The same viewer is what a question or a permission request needs (docs/engine-probes/bot-mode.md, question 7).
```
