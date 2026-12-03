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

`lib/stopped-turn.ts` tells the closing row and reads what the turn left; `lib/conversation-messages.ts` draws the turn
as a finished one, `stopped`, at that row's place: the steps, the words the Agent had written (its partial reply, else
the last words it wrote beside a step; the Engine's own lines never), the files those words name, and each unanswered
question closed. `app/conversation-thread.tsx` draws the stop note under it.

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
