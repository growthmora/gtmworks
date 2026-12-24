# Where does the pinned Engine keep a reaction on a message, and does its Agent see it? (#1492)

**In the Engine's own session, on the message's row: gtmworks stores nothing.** Over the management listener's
JSON-RPC socket (`/api/ws`) the pinned Engine takes a reaction with `message.react`, the method Hermes Desktop's
reaction picker sends (`apps/desktop/src/store/reactions.ts`). It writes it into the row's `display_metadata.reactions`
in the Engine's session store (`hermes_state_messages.py` `set_message_reaction`), one per author (`user` or `agent`),
and the session routes gtmworks already reads a Conversation with give it back after the socket closes
(`conversation-read.md`). Nothing of it is in Desktop's own files: Desktop keeps only its on/off switch in the browser
(`apps/desktop/src/store/reactions-enabled.ts`) and mirrors it onto the Engine's config, `display.message_reactions`.

With `display.message_reactions` on, the Engine tells the Agent of a person's reaction once, as a note at the start of
its next Turn on the socket (`tui_gateway/methods_prompt.py` `_pending_reaction_notes`), and marks it `seen`. gtmworks's
managed configuration turns it on for every profile (`scripts/engine-managed.yml`, `display`).

**The Agent's own reaction is not offered on gtmworks's sessions.** Hermes gives an Agent its reaction with the
`react_to_message` tool (`tools/react_to_message_tool.py`), which writes the same store with `author: agent` and emits
`message.reaction` on the socket. The tool is in the `desktop_ui` toolset, which the Engine folds into a session only
when its source is the Desktop (`tui_gateway/agent_factory.py` `_gui_surface_toolsets`), and which ADR 0042 keeps off
for every Agent (`agent.disabled_toolsets`). The probe found it offered neither on a session gtmworks makes nor on one
made with `source: desktop` (section 4). What the Engine keeps of an Agent's reaction is still read and shown by
gtmworks on the person's message, where the tool puts it. Since #4567 an Agent reacts with a tool of gtmworks's plugin that
calls Hermes's own function (`voice-and-reactions.md`).

Measured on 2026-12-05 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine with the fake model of `engine-stack/`, on
a network with no route out. The Engine had this release's managed configuration (`scripts/engine-managed.yml`, with
`display.message_reactions`), its `.env`, the file-sync hook and gtmworks's plugin, mounted where the template mounts
them. Nothing of production was touched, and no install.

Run it again with `sh docs/engine-probes/message-reactions/run.sh` (about a minute). It stands up the throwaway Engine,
runs `message-reactions/probe.mjs`, prints the lines in section 6 and removes every container, volume and network it
made. The answer lines hold no ids and no times. The fake Engine the tests run against answers `message.react` from these
lines (`tests/fake-hermes-socket.mjs`), and `tests/engine-message-reactions.test.mjs` compares its answers with lines 1.1
to 1.8, 2.1 and 2.2, so a line that changes here at a pin bump fails that test until the fake learns it.

# 1. Where a reaction is kept

| Step | Method and parameters | What the Engine answered |
| --- | --- | --- |
| A row's number | the stored messages route, `GET /api/sessions/<stored id>/messages` | Each row carries the Engine's row id, `id`; a person's is the `user_row_id` that `prompt.submit` answered (1.1). |
| React | `message.react {session_id, row_id, emoji}` on the live session | `{row_id, reactions: [{emoji, author: "user", at}]}`: the row's whole list after the write (1.2). |
| Another | the same with another emoji | The person's reaction is replaced: one per author (1.3). |
| The same again | the same emoji twice | It is taken off (1.4), as Desktop's Tapback does. |
| Off | `emoji: null` | It is taken off (1.5). |
| The Agent's | `author: "agent"` | Kept beside the person's under its own author (1.6). The Agent's tool writes the same field. |
| A row of another session | any `row_id` that is not the session's | `error 4040 message not found in this session` (1.7). |
| An empty emoji | `emoji: "  "` | `error 4024` (1.8). |

`message.react` takes `newest_role` in place of `row_id` for a message not stored yet; gtmworks names the row, which a
person's message has from `prompt.submit` and a reply has once the Turn ended and the session was read.

# 2. Read back

After the socket closes, the stored messages route gives each row's `display_metadata.reactions` (2.1, 2.2), and so does
`session.history` on a new socket (2.3). A page that reloads reads the reaction where it reads the message.

# 3. The Agent hears it

With `display.message_reactions: true`, the person's reaction reaches the model once, at the start of the next Turn,
as `[The user reacted ✅ to your message: "<the reply's first 120 characters>"]` (3.1). The reaction is then marked
`seen` (3.2), and the Turn after does not repeat it (3.3). A reaction starts no Turn. Read in code, not run: with the
switch off (the Engine's default) no note is added, and the reaction is kept all the same.

# 4. The Agent's own

`react_to_message` is not among the tools offered on a session gtmworks makes (4.1), nor on one made with
`source: desktop` (4.2); none of the other `desktop_ui` tools is offered there either, only the Engine's deferred-tool
bridge `tool_search`, which every session has (4.3). Read in code, not run: where the tool is offered and called, it
writes `author: agent` on the person's latest message (or one `messages_back`) and emits `message.reaction
{row_id, reactions, role}` on the socket.

# 5. A session a Run made

A session a Run started, resumed on the socket, takes a reaction (5.1), and a Run on it afterwards starts and completes
(5.2). gtmworks offers a reaction only where a Company's Turns run on the socket all the same: that is where the
Conversation's session is held.

# 6. The run

```
--- 1. where a reaction is kept
1.1 the stored messages route gives each row the Engine's own row id (`id`), the person's the one prompt.submit answered: yes, the same
1.2 message.react {session_id, row_id: the reply's, emoji: 👍} answers: row_id the reply's: true; reactions [{"emoji":"👍","author":"user"}]
1.3 another emoji from the same person: reactions [{"emoji":"❤️","author":"user"}]
1.4 the same emoji again: reactions []
1.5 emoji: null after 💡: reactions []
1.6 message.react {row_id: the person's, emoji: 👍, author: agent} answers: reactions [{"emoji":"👍","author":"agent"}]
1.7 a row that is not the session's: error 4040 message not found in this session
1.8 an empty emoji: error 4024 emoji must be a non-empty string or null
--- 2. read back
2.1 the stored messages route, after the socket closed, gives the reply's display_metadata.reactions: [{"emoji":"✅","author":"user"}]
2.2 and the person's message's: [{"emoji":"👍","author":"agent"}]
2.3 session.history on a new socket: the reply's display_metadata.reactions: [{"emoji":"✅","author":"user"}]
--- 3. the Agent hears it
3.1 the next turn's model input holds a note of the person's ✅ (display.message_reactions in the managed configuration): "[The user reacted ✅ to your message: "Here are the three subject lines."]"
3.2 the reaction afterwards: [{"emoji":"✅","author":"user","seen":true}]
3.3 the turn after that: its own message holds the note again: no
--- 4. the Agent's own
4.1 react_to_message offered on a socket session gtmworks makes (session.create {profile}): no
4.2 on a session made with source: desktop, react_to_message offered: no
4.3 and the desktop_ui tools besides it offered there: tool_search
--- 5. a session a Run made
5.1 message.react on a Run's session resumed on the socket: answers [{"emoji":"👍","author":"user"}]
5.2 a Run on that session afterwards: starts, ends completed
```
