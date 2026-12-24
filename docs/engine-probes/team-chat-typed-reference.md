# Is a reference typed in a Team chat words to the Engine? (#4771)

**Yes, as gtmworks sends it.** Measured on 2026-12-24 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and gtmworks's plugin where the
template mounts them, and the fake model of `engine-stack/`. Run it again with
`sh docs/engine-probes/team-chat-typed-reference/run.sh` (about a minute); an answer other than the recorded one exits non-zero.

The Engine finds the references of a turn's words itself (`agent/context_references.py`, `REFERENCE_PATTERN`) and puts what it
read under them. In a Team chat only the lines gtmworks writes above the words, one for each file a Member attached, are meant
for that. So gtmworks puts an invisible joiner after the "@" of any other: its server for a person's words
(`lib/reference-text.mjs` `asWords`), its plugin's `pre_tool_call` for what an Agent writes with `message_agent`
(`lib/engine/gtmworks-plugin/surface.py` `words`). The Agent reads the name and opens the file with its own tools.

| | Question | Answer |
| --- | --- | --- |
| T1 | The line gtmworks writes for an attached file? | Read, as before. |
| T2–T6 | A file, a folder, a file of the Agent's own folder, the changes or the history, typed in the words? | Words, kept as typed. |
| T7 | A file named in what one Agent writes to another? | Words, kept as written. |

`@url:` is left to the Engine, as in a private Conversation. A pin bump that adds a kind the Engine reads from its disk adds it
to both places; `tests/typed-words.test.mjs` holds the two to one rule and to the pinned pattern.
