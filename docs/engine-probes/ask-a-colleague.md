# Can an Agent have another one do something from a private Conversation? (#4787)

**Yes, by a Card, and the answer comes back to the same Conversation.** Measured on 2026-12-24 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and gtmworks's plugin where the
template mounts them, and the fake model of `engine-stack/`. Run it again with `sh docs/engine-probes/ask-a-colleague/run.sh`
(about two minutes, most of it the dispatcher's wait); an answer other than the recorded one exits non-zero.

Hermes gives `message_agent` to a Bot Chat's session alone (`tools/bot_mode_dm.py` `message_agent_authorized`), so in a
private Conversation the way is a Card (ADR 0037). `kanban_create` subscribes the session it is called in
(`tools/kanban_tools.py` `_maybe_auto_subscribe`), and the chat socket's poller brings the news and starts a Turn with it
(`tui_gateway/session_notifications.py`), at once while the session is live there, or when it is next opened.

| | Question | Answer |
| --- | --- | --- |
| A1 | A Card for a name no Agent has? | Refused, with the names there are. Before the plugin's check the Engine made it, for `designer`, and it stayed `ready` for good. |
| A2 | A Card for an Agent by the Arabic name people call it? | Its assignee is that Agent's profile, and its worker did it. |
| A3 | How does the news come? | A user row with no mark of its own: `✔ [default] @<profile> Kanban <card> done — <title>`, then the first line of the result, 200 characters at most. The gateway's own wording (`[kanban] Task …`) is for its chats alone. |
| A4 | What does the page draw? | One line saying the Task is done, with the Agent's answer under it, and no message of the person's. |
| A5 | A result that has the main Agent call a team tool, while the Administrator's mark is live? | Refused: the Turn is nobody's message (`presses.py`). |
| A6 | The same call in the Administrator's next message? | It reads the team. |
| A7 | A Card made in the Team chat? | Its news comes back there too, and the Agent answers it, in the gateway's own words with no writer: `[kanban] Task <card> completed.`, its title, and its assignee by profile. |
| A8 | Asked "did you tell <Agent>?" in a private Conversation (#4997)? | The model is asked with the rule that it offers a Card by name and makes nothing yet; the Turn that offers one leaves no Card on the board. |
| A9 | Told "yes, hand it over"? | One Card, for that Agent. A message the person wrote earlier in the Conversation is not on it, and its worker is never asked with it. |

A8 and A9 were measured on 2026-12-25 on the same image. The fake model says and calls what the probe writes for it, so they show
what the rule reaches, and what a Turn and a Card carry, not that a real model keeps the rule.

What the change leans on: the `pre_tool_call` hook's `modify` and `block`, `hermes_cli.profiles` `list_profiles` with each
one's `display_name`, the `user_message` of `pre_llm_call`, and the words of `_format_kanban_event_text`, which
`lib/kanban-notice.mjs` and `presses.py` `TASK_NEWS` read.
