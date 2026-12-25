# Does a press on an Agent's page carry an Administrator's right? (#4565, ADR 0086)

**No, with Hermes's code unchanged.** Measured on 2026-12-25 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin mounted as an install mounts it and the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/page-press/run.sh` (about a minute). An answer other than the recorded one exits non-zero.
The messages go on the Engine's chat socket as gtmworks sends them, into one private Conversation with the main Agent. Each Turn
calls the tool that reads the team, which only an Administrator may ask for.

| | Question | Answer |
| --- | --- | --- |
| P1 | An Administrator's own message? | The tool reads the team. |
| P2 | A press, on a session that still has the Administrator's mark? | Refused. The Engine keeps the message with its marker line. |
| P3 | A press, and the session is marked again while its Turn runs, as for the Administrator's next message? | Refused, before and after. |
| P4 | The Administrator's next own message? | The tool reads the team again. |

## How it is known

- The Engine calls a plugin's `pre_llm_call` hook once as each Turn begins, with the message it answers (`user_message`,
  `agent/turn_context.py`), and calls the hooks in the order they were registered.

## The browser's part

Whether a person has just pressed something in a frame is told by the browser to the frames around it (`navigator.userActivation`),
and a press elsewhere in gtmworks is not told to them. `tests/components/agent-made-page.test.tsx` proves both in Chromium 156, with a
page that holds the key it should not have. It was not run in Firefox or Safari here.
