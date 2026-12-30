# Whose message does a waiting Team chat wait for? (#5081)

**The Engine tells a plugin, and with nobody on the chat it asks no question at all.** Measured on 2026-12-25 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin mounted as an install mounts it and the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/waiting-prompts/run.sh` (about a minute). An answer other than the recorded one exits non-zero.
The messages are sent, answered and stopped as gtmworks does it, on an Agent's own Bot Chat.

| | Question | Answer |
| --- | --- | --- |
| W1 | Nothing asked yet? | The list is empty. |
| W2 | The Agent asks a question while nobody has the chat open? | It is not asked. The Engine declines it at once and the Turn goes on. |
| W3 | The Agent asks a permission while nobody has the chat open? | It waits, and the plugin is told the delivery of the message it is asked for, also while another message waits behind it. The Run's own record names no prompt. |
| W4 | Answered from a page? | Taken as any answer is. |
| W5 | The message behind it asks a question while a page has the chat open? | It waits, with that message's own delivery. |
| W6 | Answered? | Nothing waits after it. |
| W7 | A Turn stopped at its question? | The Run ends as `cancelled`, and nothing waits. |
| W8 | A Turn stopped as it works on its reply? | The Run ends as `cancelled` too. |

## What it means for the notification

- A permission request in a Team chat is told to the Member whose message it is asked for, whether or not anybody has the chat open.
- A question in a Team chat is told while somebody has the chat open and that Member does not look at it. With nobody on the chat
  there is no question to tell: the Agent goes on without an answer, and the Member is told once, that it answered.
  gtmworks holds no viewer of its own on a chat nobody has open (ADR 0041), so it does not change what the Engine does then.
- A private Conversation is not in this: gtmworks holds its Turn itself (ADR 0046), and both are asked and told with every page closed.

## How it is known

- The Engine calls a plugin's `on_session_prompt` and `on_session_prompt_settled` hooks as a prompt opens and as it is settled, with
  its id and its message's delivery. The plugin keeps those two ids and the moment in its own store (`waiting.py`), no word of the prompt, and
  answers them on `GET /api/plugins/gtmworks/waiting`.
- A Run's record names the same delivery, so gtmworks knows whose message it was without the Engine being told of any person.
