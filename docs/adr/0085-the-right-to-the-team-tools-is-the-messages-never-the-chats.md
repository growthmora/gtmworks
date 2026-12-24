---
status: accepted
date: 2026-12-24
---

# The right to the team tools is the message's, never the chat's

Omar asked on 2026-12-23 that an Administrator be one in a Team chat too, and agreed to this rule: the right belongs to the
person who wrote the message (#4607). It replaces item 2 of
[ADR 0043](0043-the-main-agent-manages-the-team-through-the-plugins-tools.md) for the main Agent's Team chat; a private
Conversation stays as it is there.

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

## Consequences

- Measured on the pinned Engine with two people, before, after and while the other's turn runs
  (`docs/engine-probes/team-chat-writer.md`). Each bump of the Engine pin runs that probe again.
- The Engine takes a message with an author up to 16,200 characters. A longer one is sent whole without it, and carries no right.
- A mark lives an hour. A message that waits longer behind other turns is answered without the right.
- Everyone in the Team chat reads what the main Agent answers about the team there, as they read the rest of the chat.
