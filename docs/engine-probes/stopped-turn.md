# What does a Conversation's session hold for a turn its person stopped? (#1330)

**The whole turn, closed by one assistant row of the Engine's.** A Run stopped with its own route
(`POST /p/<profile>/v1/runs/<id>/stop`, as gtmworks stops a Conversation's Run) ends `cancelled`, and its session keeps
the person's message, every call the turn made with its result, and one last assistant row that marks the stop. The
next message is an ordinary turn after it. So gtmworks can draw a stopped turn from the session on every read, with
nothing of its own stored.

Measured on 2026-12-03 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on the throwaway Engine of `engine-stack/` with its fake model,
through the Engine's own HTTP routes only. Run it again with `sh docs/engine-probes/stopped-turn/run.sh` (about a minute).

## The row that closes a stopped turn

| Stopped… | The last row of the turn |
| --- | --- |
| before any step (A) | `role: assistant`, `display_kind: failed_turn`, "Your request was not processed. Send it again if you still want me to carry it out.", `display_metadata: null` |
| waiting on the model after one step, or two (B, C) | `role: assistant`, "Operation interrupted: waiting for model response (3.0s elapsed).", `display_metadata: {interrupted: true}` |
| while a step ran (D, E) | the step's result, `{"output": "[Command interrupted]", "exit_code": 130}`, then `role: assistant`, `content: ""`, `display_kind: hidden`, `display_metadata: {interrupted: true}` |
| while the model wrote its reply | read from the code, not measured (the fake model streams at once): the words written so far, `display_metadata: {interrupted: true}` (`agent/turn_api_call.py`) |

The Engine's code says why (`agent/message_sanitization.py`, `agent/conversation_loop.py _close_durable_failed_turn`,
`agent/turn_failure_copy.py`): every interrupted turn, a person's stop or another interrupt, gets the `interrupted`
mark on its closing row "so a reopened transcript still says the turn was stopped". A turn whose durable tail is still
the person's message gets the failed-turn boundary instead; it carries `display_metadata.error` (and `error_surface`)
when the turn failed with an error, and none when it was stopped. Its other words when it is interrupted are its own
too: "Operation interrupted: …", "[interrupt: no assistant output for this turn]", "[response interrupted]" and
"[the reply degenerated into a repetition loop and was interrupted]".

A question asked with `clarify` and stopped while it waited was not measured (the stack offers no `clarify`). Its
result, when one is written, lists each question with `status` answered, skipped or unanswered (`tools/clarify_tool.py`);
gtmworks reads a question with no `answered` status as one nobody answered.

## What gtmworks does with it

`lib/stopped-turn.ts` tells the closing row (a bare boundary is a stop only once marked, below) and reads what the turn left; `lib/conversation-messages.ts` draws the turn
as a finished one, `stopped`, at that row's place: the steps, the words the Agent had written (its partial reply, else
the last words it wrote beside a step; the Engine's own lines never), the files those words name, and each unanswered
question closed. `app/conversation-thread.tsx` draws the stop note under it.

## A stop before any step, told from a Turn the Engine could not finish (#3194)

The bare boundary of row A is not the stop's alone. `_close_durable_failed_turn` writes the same row, with no
`display_metadata`, for every turn whose durable tail is still the person's message when it ends without an error:
a person's Stop, and an interrupt the Engine makes itself (a restart or shutdown under the turn, a session closed or
taken over under it, the reaper's stop of a socket that went away). Its `agent_loop_stopped` hook does not tell them
apart either: every caller of `tui_gateway/session_lifecycle.py` `_interrupt_session_turn` reports `reason="user_stop"`.
A played-user round saw a Turn waiting in a rate limit's backoff, closed by an Engine restart, drawn "Stopped" though
nobody pressed Stop.

So gtmworks marks its own stops. When a Turn this process stopped (`lib/engine/turns/stop.mjs`) ends `interrupted`, it
asks its plugin's route `POST /api/plugins/gtmworks/turn-stops` (`lib/engine/turns/events.mjs`, `lib/engine/plugin.mjs`
`markStop`). The Engine sends `message.complete` only after `run_conversation` returns, and the boundary is written and
flushed before it returns (`tui_gateway/prompt_turn.py`, `agent/conversation_loop.py`), so the boundary is there to
mark. The plugin (`lib/engine/gtmworks-plugin/stops.py`) sets `display_metadata` to `{"interrupted": true}` on that
Turn's own closing row (the last row before the next person's message after the row of the message the Turn answered,
which gtmworks was told at its send; the session's newest row when it was not), only when it is a bare `failed_turn`
boundary, in the store's own write transaction
(`SessionDB._execute_write`, as `set_message_reaction` writes a reaction into the same column). The Engine may have
written the session's rows again since the send, each message on a new row with the same `message_uid`
(`session-read.md`): the plugin reads the message's row by its uid first, and passes over the Engine's own `user` notes
(#4477). A session compacted in the middle of the Turn has the message on its own new row, or restated behind the summary on a
row that names the message's uid in `absorbed_message_uids`; the plugin finds either, and passes over what the
compaction wrote with no one's words: a bare summary (`_compressed_summary`), the kept task list (`TODO_INJECTION_HEADER`) and the
stand-in line (`COMPRESSION_CONTINUATION_USER_CONTENT`), both read by their words, to check at each Engine pin bump,
and only before the Turn's last word (an `assistant` row with no `tool_calls`): after it the same words are a person's own. Both shapes were written with the pinned Engine's own
`_reappend_inflight_user_task` and `SessionDB.archive_and_compact` and marked (#4650). `lib/stopped-turn.ts`
then reads a marked boundary as a stop, and a bare one as a Turn that did not finish, with Try again. A read of the
Conversation's session waits, at most 3 s, for a mark still on its way (`lib/engine/turns/read.mjs` `stopMarked`), so the
read that follows the Turn's end draws it stopped. An ask with no answer, or one the
Engine failed, is made three times in all, and one that never got through is logged (#5280). So is a Team chat Stop's read of the row the mark names. A mark the plugin could not write leaves the bare row, drawn as did
not finish: the honest reading when gtmworks cannot prove the stop, never a guess.

What it leans on, checked again at each Engine pin bump: `hermes_cli.profiles.list_profiles`,
`hermes_state_registry.acquire`/`release`, `SessionDB._execute_write`, the `messages` columns `session_id`, `role`,
`active`, `display_kind`, `display_metadata`, `content`, `tool_calls`, `message_uid`, `absorbed_message_uids` and `_compressed_summary`, and the order `_close_durable_failed_turn` then `message.complete`.
A Stop whose Turn ends while gtmworks is not following it (its socket dropped and the end never read) leaves the bare
row, drawn as did not finish.

## The probe's lines

```
A before any step: {"role":"user","display_kind":"internal_notification",…,"content":"Write me a plan.\nDELAY 20\nREPLY never seen",…}
A before any step: {"role":"assistant","display_kind":"failed_turn",…,"content":"Your request was not processed. Send it again if you still want me to carry it out.","display_metadata":null}
B after a step: {"role":"assistant","display_kind":null,"finish_reason":"tool_calls","tool_calls":["skills_list"],…}
B after a step: {"role":"tool",…,"tool_name":"skills_list",…}
B after a step: {"role":"assistant","display_kind":null,"finish_reason":null,…,"content":"Operation interrupted: waiting for model response (3.0s elapsed).","display_metadata":{"interrupted":true}}
B then a message: {"role":"user",…,"content":"And now?\nREPLY after the stop",…}
B then a message: {"role":"assistant",…,"finish_reason":"stop",…,"content":"after the stop",…}
C after two steps: {"role":"assistant",…,"content":"Operation interrupted: waiting for model response (2.1s elapsed).","display_metadata":{"interrupted":true}}
D during a step: {"role":"assistant",…,"tool_calls":["terminal"],…}
D during a step: {"role":"tool",…,"tool_name":"terminal","content":"{\"output\": \"[Command interrupted]\", \"exit_code\": 130, \"error\": null}",…}
D during a step: {"role":"assistant","display_kind":"hidden",…,"content":"","display_metadata":{"interrupted":true}}
E during a second step: … the same, after the first step's result
```

Each Run read `cancelled` after its stop, which answered 200.
