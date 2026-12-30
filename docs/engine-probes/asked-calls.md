# Can a person see the whole call a rule of the Engine's asks about? (#5144)

**Yes, from gtmworks's plugin, while the request is open.** A rule of `approvals.tools` that says `ask` shows a person the call's
arguments as JSON cut at 600 characters, and the Engine says the rest nowhere. Measured on 2026-12-25 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, unmodified, with gtmworks's plugin mounted as an install mounts it and the fake model of
`engine-stack/`.

Run it again with `sh docs/engine-probes/asked-calls/run.sh` (about two minutes). An answer other than the recorded one exits
non-zero. The App is the stand-in of the app-reload probe, named `meta-ads`; its tool is called with a long note, a key, and
`fields: {"status": "PAUSED"}` last. The request is read and answered with gtmworks's own code.

| | Question | Answer |
| --- | --- | --- |
| A1 | In a private Conversation, does the request show the whole call? | Yes: every argument, `PAUSED` included, the key hidden. |
| A2 | Which of the Engine's two processes holds it? | The management process alone. |
| A3, A4 | Allowed once? | The tool runs once, and neither process holds anything after. |
| A5 | In a Team chat? | The same whole call, the key hidden. |
| A6 | Which process holds it? | The gateway alone. |
| A7, A8 | Refused? | The tool never runs, and neither process holds anything after. |

## How it is known

- The plugin's `pre_tool_call` hook runs before the rule asks. The plugin asks the Engine's own rule whether it will, and holds the
  arguments as the Engine's own redaction leaves them, under the rule key the Engine asks with, which carries a digest of them.
- `pre_approval_request` and `post_approval_response` are called in both processes as a request opens and closes. By the first of
  them the request is in the Engine's queue, which gives its id and its rule key. `on_session_prompt` is not called for a request in a private
  Conversation.
- A Team chat's request reaches gtmworks with no rule key, so the tool is known by the Engine's words of the rule and of the call.
