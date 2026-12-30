# What is an Agent told of the screen it is read on, and can it write to the Engine itself? (#4537, ADR 0082)

**By itself the Engine tells every chat of gtmworks that it is a terminal. With this release's managed configuration and
plugin, each session is told what gtmworks shows there, chats already open included, and a message to the Engine's own profile
is refused on every path that runs the tool.** Measured on 2026-12-23 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/chat-surface/run.sh` (about four minutes). An answer other than the recorded one exits
non-zero. Each prompt is read read-only from the profile's `state.db`.

## 1. What each session is told

| Session | Platform | The Engine's own words | Now |
| --- | --- | --- | --- |
| A private Conversation | `tui` | "no attachment channel", a file is delivered "by stating its absolute path" | what a chat shows: Markdown, a file by a `MEDIA:` line, a page, a drawing, a diagram, choices |
| A Team chat (the Bot Chat) | `cli` | "a plain terminal", "Markdown does NOT render", and the same on files | the same as a private Conversation |
| The Run API (a Plan card's mention) | `api_server` | "assume plain text" | read as plain words, no file attached |
| A Routine's run | `cron` | true, and kept: no user present, the last answer is delivered | beside it, how a file is handed over |
| A Card's run | `kanban` | none | the Card's window, `artifacts` and the summary's `MEDIA:` line |

- `platform_hints.<platform>.replace` in the managed file is read by every session (`agent/system_prompt.py`
  `_resolve_platform_hint`); an empty `replace` keeps the Engine's words, so the file holds one true sentence.
- A Routine's run is still given the Company's Skills in the room that is left (#1884).

## 2. Chats already open

A private Conversation and a Team chat were opened while the plugin said older words, then the Engine was started on this
release's. The start recorded one refresh epoch for the profile (`prompts.py` `renew`; `hermes_state_prompt_refresh.py`), and
each chat stored the new words on its next turn. A second start with the same words recorded nothing.

## 3. A message to the Engine's own profile

`message_agent` is offered in a Team chat and run apart from the other tools (`agent/inline_tool_executors.py`), but each way
to it asks the plugin's `pre_tool_call` hook first: one call at a time and calls side by side (`agent/tool_executor.py`
`_pre_tool_block`), and the direct one (`agent/agent_runtime_helpers.py` `invoke_tool`).

| Asked in a Team chat | Answer |
| --- | --- |
| `hermes`, `@Hermes`, `default`, and an Agent with `hermes` in one list | refused, with what to do instead |
| Two calls side by side in one message | both refused |
| Through Hermes's `tool_call` | "not a known tool name": that way never reaches it |
| The Engine's own profile after all of these | no message in it |
| Another Agent of the Company | `queued`, as before |

**How often Agents may ask each other.** Since v1.1.0 Hermes ends an exchange between Agents at four messages, each reply that
comes back counted (`agent/bot_chain.py`, `gateway.bot_loop_guard.max_hops`), and says a person's message starts a new one. It
does not know gtmworks's people: their words come through its Run API, which it keeps as the gateway's own (`display_kind`
`internal_notification`), so after two questions to colleagues an Agent could ask nobody until its chat had been still for ten
minutes. The plugin ends the count where a person's message starts a turn (`surface.py` `new_exchange`). Measured: four messages
of people in a row each had their Agent ask a colleague; four turns with no person's name on them were refused at the limit.

The roster in the prompt still lists `@hermes`: `tools/bot_mode_probe.py` `_roster` puts it there with no setting.

## 4. A file that did not arrive (#4549)

`pre_llm_call` may return words the Engine adds to the person's message for the model alone (`agent/turn_context.py`
`_collect_pre_llm_call_context`). gtmworks's plugin reads the last reply there and looks for the files it named.

| The last reply named | The model reads, with the next message |
| --- | --- |
| A file that is in the Agent's folder | nothing more |
| A file that is not there, in a Team chat and in a private Conversation | which file, and that it is not there |

The note is not in the message the session keeps as the person's, so no chat shows it.
