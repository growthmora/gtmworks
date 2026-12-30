---
status: accepted
date: 2026-12-24
---

# The right to the team tools is the message's, never the chat's

Omar asked on 2026-12-23 that an Administrator be one in a Team chat too, and agreed to this rule: the right belongs to the
person who wrote the message (#4607). It replaces item 2 of
[ADR 0043](0043-the-main-agent-manages-the-team-through-the-plugins-tools.md) for the main Agent's Team chat.

Amended on 2026-12-25 (Omar): the same rule holds in a private Conversation, item 7. A Turn the Engine starts by itself there has no
Administrator's right.

## Context

- The team tools ask for a mark gtmworks writes on a session before an Administrator's Run. A Team chat is one session for
  everyone, and a message can wait there behind another person's turn. A mark on that session would give the right to whichever
  turn is running.
- The words "Message from …" at the head of a Team chat's message are text, which anybody can write.
- Hermes carries who wrote a message beside its words: the `author` of a Run (`gateway/session_ingress.py`) stays with the
  queued message and is that turn's own, for its hooks and its tools.

## Decision

1. **Each message a person sends the main Agent's Team chat names its writer to the Engine**, with Hermes's own `author`. Its id
   holds the person gtmworks signed in and the send's own key (`lib/team-chat-writer.mjs`). No word of the message is read for it.
2. **An Administrator's message is marked, not the chat.** gtmworks asks the database at each send whether the person is an
   Administrator now, and writes the mark under that message's name before it is sent.
3. **A team tool acts only in the turn that message started** (`gtmworks-plugin/writers.py`): the turn recorded as it began, its
   author now and the mark must name the same person and the same message.
4. **What joins or follows a turn brings no right**: another person's message, a Routine, another Agent's message, a sub-agent and
   a turn that starts by itself carry another author or none. A press on an Agent's page is sent with neither writer nor mark,
   and the plugin gives its turn no right (ADR 0086): its words are an Agent's.
5. **Removing an Agent waits for the same Administrator's next message**, as in a private Conversation. A "yes" from anyone else
   in the chat, or in a page the Agent read, removes nothing.
6. **What the tools did is kept as before**: in the Activity log under the person whose message it was.
7. **In a private Conversation the right is the person's own message's too.** gtmworks still marks the session before each of the
   Administrator's messages (ADR 0043), and the plugin gives that mark only to a Turn such a message started
   (`gtmworks-plugin/presses.py`, `marks.read`): sent now, from the queue, run again or retried. An answer to a box the person presses
   in that Turn is part of it. Every other Turn is the Engine's own and has no right: a background command, a sub-agent or a Task
   ended, a goal, a loop or a heartbeat goes on, a restart cut a Turn, or a kind the Engine gets later. A person's message is known by
   the Engine's own record of it, never by its words, and a Turn whose start is not known has no right.
8. **The Agent says so and stops.** The refusal has it tell the person in plain words what it was about to do and that they need to
   ask for it again in a new message, and not call the tool again in that Turn.

## Consequences

- In a private Conversation, work that goes on by itself and then wants to make or change an Agent needs one more message from the
  person. Omar knows this cost and accepted it.
- Words sent into a running Turn that ends before reading them start a Turn the Engine keeps no person's record for, so they carry no
  right: the Agent asks for them again. Measured with the other kinds of Turn on the pinned Engine
  (`docs/engine-probes/own-turn.md`), and each bump of the Engine pin runs that probe again.

- Measured on the pinned Engine with two people, before, after and while the other's turn runs
  (`docs/engine-probes/team-chat-writer.md`). Each bump of the Engine pin runs that probe again.
- The Engine takes a message with an author up to 16,200 characters. A longer one is sent whole without it, and carries no right.
- A mark lives an hour. A message that waits longer behind other turns is answered without the right.
- Everyone in the Team chat reads what the main Agent answers about the team there, as they read the rest of the chat.
