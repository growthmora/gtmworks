---
status: accepted
date: 2026-12-23
---

# An Agent is told where it is read, and the Engine itself is no teammate

Omar asked for both on 2026-12-23. It replaces one line of [ADR 0037](0037-an-agents-team-chat-is-the-engines-bot-chat.md),
"No limit on which profile an Agent may message", for the Engine's own profile only.

## Context

- Hermes tells each session what its reader's screen shows, by platform. gtmworks's sessions take platforms made for other
  screens: a private Conversation is `tui` and a Team chat `cli`, whose words say that Markdown does not render, that no
  file can be attached, and that a file is delivered by stating its path. gtmworks draws Markdown, files and pages, so
  Agents sent people paths and links to other services instead.
- A chat replays the prompt it was opened with. A Team chat lives for months, so a release's new rules reached only new chats.
- Hermes lists its bare root profile as a teammate, `@hermes`, on every install, and no setting takes it out
  (`tools/bot_mode_probe.py` `_roster`). Omar had decided twice to add no limit there. He changed it after an Agent, told to
  report a fault to Hermes, sent the report to that profile: nobody read it, and the person got a raw provider error.

## Decision

1. **The managed configuration replaces those words** (`platform_hints`, `scripts/engine-managed.yml`), and gtmworks's plugin
   says what is true in each place: a chat, a Card, a Routine and the Run API (`gtmworks-plugin/surface.py`). A sentence there
   is a promise the pages keep; the two change together.
2. **When gtmworks's own prompt texts change, the open chats read them from their next turn.** The plugin records Hermes's own
   profile-wide refresh as it loads, once for each change (`prompts.py` `renew`).
3. **A message to `@hermes` or `default` is refused before anything is sent**, by the plugin's `pre_tool_call` hook, with what to
   do instead: ask one of the Company's Agents, or the person in the chat.
4. **Agents message each other with no limit, as before.** Only the Engine's own profile is refused. Old lines to `@hermes` in a
   chat are still drawn.

## Consequences

- A change to those texts costs each open chat one rebuild of its prompt.
- Hermes still lists `@hermes` in the prompt, so an Agent may try it once; the refusal tells it the rest.
- Each bump of the Engine pin runs `docs/engine-probes/chat-surface/run.sh` again: the platform names, `platform_hints`, the
  refresh and the hook on `message_agent` are the Engine's.
