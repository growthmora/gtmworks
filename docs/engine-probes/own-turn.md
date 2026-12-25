# Which Turns of a private Conversation have an Administrator's right? (ADR 0085)

**Only one a person's own message started, with Hermes's code unchanged.** Measured on 2026-12-25 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin mounted as an install mounts it and the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/own-turn/run.sh` (about a minute). An answer other than the recorded one exits non-zero.
The messages go on the Engine's chat socket as gtmworks sends them, each question in a private Conversation of its own with the
main Agent, whose session is marked for the Administrator all the time. Each Turn calls the tool that reads the team, which only an
Administrator may ask for.

| | Question | Answer |
| --- | --- | --- |
| N1 | An Administrator's own message, and one that waited in the queue behind it? | Both read the team. |
| N2 | The message run again? | It reads the team. |
| N3 | The Turn the Engine starts when a background command ends? | Refused. |
| N4 | The Administrator's next own message after it? | It reads the team. |
| N5 | The Turn the Engine starts when a sub-agent ends? | Refused. |
| N6 | A goal's first Turn, which the person's message starts, and the one it goes on in by itself? | The first reads the team, the second is refused. |
| N7 | A message with an image? | It reads the team. |
| N8 | Words sent into a running Turn that ended before reading them, which the Engine then starts a Turn with? | Refused: the Engine keeps no record that a person sent them. |
| N9 | The rest of a Turn, after the person answered a box in it? | It reads the team. |

## How it is known

- A message sent on the chat's socket is written to the session as it is sent, and its record says so
  (`_submit_row_session_id`, `tui_gateway/session_workdir.py` `_write_submit_user_row`). The Turn it starts gets that record as the
  last message of its history, which the Engine hands to a plugin's `pre_llm_call` hook (`conversation_history`,
  `agent/turn_context.py`). A Turn the Engine starts by itself begins from words alone.
- A message the Engine passes to its other process, because that one has work for the session, runs there with its viewer named
  (`gateway/session_ingress.py` `viewer_turn`). This was read in the code; `tests/plugin-own-turn.test.mjs` holds the plugin's side.
- If a later Engine names the record another way, every Turn is refused, never allowed, and N1 shows it.
