---
status: accepted
date: 2026-12-25
---

# "/" in a Team chat runs on the Agent's Bot Chat, and leaves out what does not fit a chat the team shares

Amended by [ADR 0097](0097-a-goal-and-a-loop-fit-a-team-chat-because-its-shelf-shows-and-ends-them.md) (#5069): in item 2, `/goal` and `/loop` are no longer left out. A shelf
above the Team chat's box shows both to every Member and ends them, so both fit.

Ticket #4476. "/" in a private Conversation lists the Agent's Skills and the commands a person's Role allows (#1490); in a Team chat it
listed nothing. It changes two earlier choices:

- item 8 of [ADR 0046](0046-a-private-conversations-turns-run-on-the-engines-socket-and-gtmworks-holds-it.md), "The Team chat is not
  moved by this": the Team chat still runs on the Bot Chat, and now has the private Conversation's "/";
- the first line of "Out of Scope" in spec #2076, "Commands ("/"), steering and the queue of waiting messages in the Team chat
  (decision 0129: later)": commands and Skills are in; steering and the queue stay out.

## Context

- A Bot Chat belongs to Hermes's messaging gateway. The Engine's `command.dispatch` works on it for Skills and for most commands, and
  answers `unsupported_command` for others (`docs/engine-probes/team-chat-viewer.md`, question 6). While the Agent works it runs
  Skills and some commands, and answers that the Agent is running for the rest.
- The chat is read by the whole team, and every message in it is a person's, under their name.
- A Skill and a command such as `/plan` answer a message for the client to send. The rest answer words.

## Decision

1. **One gate.** `lib/engine-commands.mjs` holds each command's Role for both chats. Beside the Role it says whether the command
   fits a Team chat (`team`), with the reason. A command nobody classified is not listed, and a test fails for it.
2. **Left out**: what rewrites or removes what the team reads (`/undo`, `/retry`, `/title` and the like), what acts on a running
   Turn or waits for its end (`/steer`, `/queue`), what sets work going on in the chat with nothing on the screen to show or stop it
   (`/goal`, `/loop`), what needs a model of its own that a Run cannot name (`/moa`), and what the Engine refuses on a Bot Chat. None is listed and then refused. Typed by hand, it says to use a
   private conversation.
3. **The run is one named call of gtmworks's plugin route**, `command`, on the route's own chat. A caller gives a command and its words,
   never a session or a method. gtmworks's server checks the Role and the fit again at every run.
4. **A message a command writes is the person's own**: it goes through the same send as any message of the chat, a Run with its
   `delivery_id`, so the chat shows who asked. It is drawn as what the person typed, not as the Engine's instructions.
5. **A command's words are shown to the person who ran it** and are kept nowhere, neither by gtmworks nor in the chat.
6. **A command that cannot run now says so and keeps the typed words.** It is not queued.

## Consequences

- A command a new Engine adds is hidden in the Team chat until someone classifies it, as it already is until it has a Role.
- The words the Engine uses for a busy Agent, and the first lines of `/plan`, `/learn` and `/blueprint`, are read by gtmworks. The
  probe's question 6 runs at each bump of the Engine pin and fails when they change.
- An Engine whose plugin is of an earlier release has no such call: the chat says the Agents need their update.
- The Engine answers its list of Skills from memory and reads the disk behind that answer, so a Skill just added may
  take a few seconds and one more opening of "/" to show, in both chats.
