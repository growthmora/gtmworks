---
status: accepted
date: 2026-12-30
---

# The main Agent manages its team by itself, and a person who asks it has the right of their own Role

The main Agent's team tools act only in the Turn that an Administrator's own message started
([ADR 0085](0085-the-right-to-the-team-tools-is-the-messages-never-the-chats.md)), so what it finds wrong in its team
with nobody there waits until a person writes to it. Omar decided that the main Agent has full control of its team and asks for
nothing first, and that a person who is no Administrator does not get that control by asking for it (2026-12-30, #5535).

**Decided, not built yet.** Until the spec that follows is built, ADR 0085 holds in the code: a team tool refuses in every Turn that
an Administrator's own message did not start.

## Context

- The main Agent answers for the team and holds each Agent to its goal
  ([ADR 0101](0101-the-main-agent-agrees-to-a-decision-under-a-strategy-a-person-handed-over.md)), and a Company's ordinary
  day is to run with no person in it
  ([ADR 0102](0102-a-numbers-page-figure-is-read-by-gtmworks-and-an-agent-reaches-every-other-source-whole.md), item 9).
- On one Company, in eight days, the team tools refused the main Agent 36 times for want of an Administrator's message: 33 times
  when it only read who is on its team, 3 times when it put a Routine on an Agent.
- gtmworks and the Engine know whose message a Turn answers from their own records, never from its words (ADR 0085;
  [ADR 0092](0092-an-agent-draws-a-whiteboard-by-the-right-of-the-person-it-answers.md), item 2).
- Members of other Roles write to the main Agent, in a private Conversation and in its Team chat. A right that was the main Agent's
  in every Turn would be theirs too.
- Hermes exports an Agent's whole profile, and gtmworks already calls that export to copy an Agent into another Company.

## Decision

1. **Work that no person asked for is the main Agent's own, and in it the main Agent has an Administrator's right over the team.** It
   reads the team; changes an Agent's instructions, model, Fallback model and thinking effort; makes, changes and orders Routines;
   makes an Agent and removes one; gives an App; installs a Skill or a plugin; and makes, changes and deletes a Webhook. It asks
   nobody first.
2. **Work that a person asked for has that person's right, for as long as it goes on**: their message, a goal or a loop set by it,
   what comes back to it from a sub-agent or a Task, and a Task or a Routine made for them. An Administrator's work has all of
   item 1. For anyone else the main Agent does what their own Role may do in gtmworks. What is more than that goes to the
   Administrators as a request in the Inbox, and the person is told that it was sent.
3. **It tells after.** What it did by itself is in the Inbox with how it is undone, and in the Activity log under its own name.
   Before it removes an Agent by itself, a copy of the whole profile is kept for 30 days, from which the Agent can come back.
4. **Some things stay with people**: a sign-in with a person's account and a one-time code; Members and their Roles; the main Agent's
   own settings; money put in; agreeing to a Goal or a Strategy and handing it over (ADR 0101, items 1 and 2); and lifting a Pause
   that a person pressed
   ([ADR 0105](0105-a-pause-holds-what-no-person-started-and-an-early-alert-takes-the-place-of-a-ceiling.md), item 4). What
   reaches outside keeps its gate: publishing, spending, a price or an offer, and a message to a named person each open by an
   Administrator's press, one kind at a time, and the main Agent opens none of them to itself.
5. **Where somebody else chose the words, the right is nobody's.** The Run of an outside event has no team tool, whatever the power
   of its Webhook ([ADR 0078](0078-a-public-door-for-an-outside-systems-signed-event.md), item 9), and neither has a press on a
   page that an Agent made
   ([ADR 0086](0086-a-press-on-an-agents-page-is-the-persons-message-and-no-administrators-right.md)).
6. **What it installs comes from Hermes's own hub and catalogue**, after Hermes's own scan, and a plugin stays only when it is proved
   ([ADR 0087](0087-an-agent-offers-a-plugin-in-the-chat-and-one-that-breaks-is-switched-off.md), items 4 and 6).
7. **The other Agents ask the main Agent, not a person.** They have no team tool. What one of them lacks reaches the main Agent as a
   message or a Task, and the main Agent decides. In a chat with a person, the boxes of
   [ADR 0083](0083-an-app-is-connected-in-the-chat-and-an-agent-reports-a-fault-itself.md) and ADR 0087 stay.

## Considered options

- **A request in the Inbox for each act, with a hand-over for those that can be undone.** It was the recommendation put to Omar, and
  removing an Agent, giving an App, installing and opening a Webhook would always have asked. He did not take it: the main Agent
  acts in his place.
- **The main Agent's right in every Turn, whoever asks.** Rejected: each Member who may write to it would be an Administrator.
- **The main Agent judges each Member's request by itself.** Rejected: a model can be talked into it, and code knows who asked.
- **Full control outside the Company too, from the first day.** Rejected: a mistake in the team is undone, while an ad that should
  not have run spends money that does not come back and a wrong Post has been seen. One press for each kind ends at the same place.

## Consequences

- What the main Agent reads, a page, a file or a customer's words, can ask it for a team act. The missing mark stopped that. What is
  left is the main Agent's own judgement, the record and the undoing. Omar was told so before he settled the rest.
- Code holds who asked for a message and for what goes on from it, for a Task a person made and for a Routine made for one. A request
  that travels through another Agent reaches the main Agent as that Agent's words, and there the main Agent judges.
- An Administrator's work that goes on by itself in a chat no longer waits for one more message from them, the cost ADR 0085 names.
- When this is built, items 3, 4, 5 and 7 of ADR 0085 change, and the Administrator's press of ADR 0083 and ADR 0087 with them, for
  the main Agent's own work alone.
- Who the Administrators are in a Company run for someone else is not said here.
