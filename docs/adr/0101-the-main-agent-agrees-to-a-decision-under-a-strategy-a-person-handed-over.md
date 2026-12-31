---
status: accepted
date: 2026-12-30
---

# The main Agent agrees to a Decision under a Goal or a Strategy a person handed over

Only a person agreed to a node of a whiteboard ([ADR 0095](0095-whether-a-node-is-agreed-to-is-worked-out-from-its-last-agreed-words.md),
item 8). On a board that a Company's Agents worked every day, nothing was ever agreed to: a Proposed node waited on the board, in
nobody's Inbox, and the Agents worked on from proposed words. This records who agrees besides a person, under what, and what an
agreement nobody pressed must hold (Omar, 2026-12-30, #5531).

**Decided, not built yet.** Until the spec that follows this is built, item 8 of ADR 0095 holds in the code: the database refuses an
Agent's mark.

## Context

- A person's yes for every Decision stops the work until they press. An Agent's yes for everything leaves nothing to stop a wrong
  strategy but the money running out.
- A person does not open a node to be asked. What is asked of them has to reach them where they look, and be answered there or in the
  chat they are in.
- gtmworks knows who wrote a message from its own record, never from the message's words
  ([ADR 0092](0092-an-agent-draws-a-whiteboard-by-the-right-of-the-person-it-answers.md), item 2), and knows the main Agent by its
  profile.
- Code can tell where a node stands, whose mark is its newest, and whether a part of its details is written. It cannot tell whether
  what is written there is true.

## Decision

1. **A Goal and a Strategy are a person's to agree to. A Decision may be the main Agent's.** The main Agent agrees to a Decision,
   keeps it and stops it by itself when the nearest Goal or Strategy above it was agreed to by a person, still has those words, is
   not stopped, and was handed over (item 2). Everywhere else it asks.
2. **Handing a Goal or a Strategy over is a Standing permission, the third kind**
   ([ADR 0100](0100-an-administrator-lets-a-routine-use-one-whiteboard-by-a-standing-permission.md) has the second). An
   Administrator gives it, in the press that agrees to the node or later, and takes it back with one press. It starts as not given:
   agreeing to a Strategy leaves the Decisions under it asked of a person. Nothing gives it by a count: how many of the person's last
   answers of that kind were a yes with no change is shown beside the choice, and the person chooses. An Agent can ask for none.
3. **Only the main Agent.** Any other Agent proposes. One Agent answers for what was agreed to, and two Agents cannot agree to two
   Decisions that pull against each other.
4. **What the main Agent agrees to by itself says four things**: the number it expects and how it is undone, as parts of the
   Decision's details, so they are among the agreed words; the day it is judged, thirty days on at the most; and which Agent looks
   after it. With one missing the agreement is refused and the node stays Proposed. Code holds that they are written. That the
   undoing is real, and that nothing under the Decision puts money in, changes a price or an offer, deletes, takes new access or
   writes to a named person, are words the Agent keeps: those always wait for a person.
5. **Agreeing gives no right to act.** Publishing, spending and every act outside the Company keep their own rule and their own
   Standing permission. A Decision the main Agent agreed to stops where its work needs one.
6. **On its day the main Agent judges what it agreed to.** It writes what came against the number, under the Decision and not in its
   words, and stops it, undoing it as written, or keeps it with a new day. The number is among the agreed words, so changing it
   makes the Decision Proposed again (ADR 0095, item 2). Under a Goal or a Strategy that is not handed over, the Agent proposes the
   verdict and a person answers.
7. **An Agent asks, and the asking waits in the person's Inbox**, with the node's words and three answers: agree; agree and hand
   over; no, with a note. What the main Agent agreed to, kept or stopped by itself is told to the person after, in the Inbox too, and
   not in a Team chat.
8. **A person's yes counts where they give it**: on the board, in the Inbox, or in a chat. In a chat the Agent records it only in
   the Turn that answers that person's own message, for the words it put to them: the database compares them with the node, as it
   does for the page (ADR 0095, item 7), and keeps nothing when they differ. The mark is the person's, says that it was given in a
   chat and through which Agent, shows in their Inbox as agreed, and is taken back as any mark of their own. A Run that is nobody's
   (ADR 0092, item 3) records no person's yes. An answer given on the board or in the Inbox is told to the Agent that asked, which
   does not ask again.
9. **What a person stopped, only a person agrees to again.** A person's Stop also wakes the main Agent, with a message in that
   person's name: it stops the open Tasks under the Decision, undoes it as written, and answers with what it undid. Code holds the
   waking and the record; the undoing is the Agent's. What the main Agent stopped, it may agree to again.
10. **A mark is a person's or the main Agent's, and says how it was given.** It stays a row of the board, beside the others (ADR
    0095, item 1): the board is gtmworks's own ([ADR 0091](0091-a-whiteboard-is-gtmworks-own-on-an-open-canvas-library.md)), and
    Hermes keeps no board and no agreement. There is no fifth state: what the main Agent agreed to is Agreed, drawn with its name
    and face, and a person who keeps it makes the newest mark theirs.

## Considered options

- **The main Agent agrees to a Goal or a Strategy too.** Rejected: nothing would then stop a wrong strategy but the money running
  out. An Agent proposes a better Strategy, and a person agrees to it once.
- **Everything under a Strategy is the Agents' from the day a person agrees to it.** Rejected: an owner teaches a team their taste
  step by step first, and the same road then serves each later gate (publishing, spending, talking to customers): asked, agreed
  to, handed over.
- **Handed over by itself after three or four agreements.** Rejected: a count cannot tell a careful yes from a quick one, and a
  right is given by a person.
- **Each Agent agrees for the number it owns.** Rejected: a target is not data yet, and two Agents could agree against each other.
  [ADR 0112](0112-a-target-is-a-number-a-person-sets-on-a-figure-gtmworks-reads.md) makes a Target data and keeps this: one Agent looks after a
  Target, and only the main Agent agrees.
- **A written list of what each Agent may decide.** Rejected: words that code cannot hold, on a screen of their own.
- **An agreement that opens the publishing and the spending under it.** Rejected: one mark of an Agent would pass every other gate.
- **Only a person's own press is their yes.** Rejected by Omar: he answers where he is asked. The writer of a message is known to
  gtmworks, and the words agreed to are compared.
- **A fifth state for what an Agent agreed to.** Rejected: it is the same agreement, and who gave it is on the mark.
- **Telling in the Team chat.** Rejected: it piles up there and is not read.

## Consequences

- A person who hands nothing over is asked for every Decision. The Inbox has to make that quick; its shape is
  [ADR 0113](0113-the-inbox-is-one-page-of-what-is-asked-what-is-stuck-and-what-was-done-and-the-bell-opens-it.md), where a Strategy's
  Decisions come in one request.
- The main Agent judges its own Decisions. A person sees them, with what came of each, on the day of the Goal or the Strategy above.
- "How it is undone" is words. A Decision whose undoing was not real is found when it is stopped.
- Any change to the words of a Goal or a Strategy that was handed over, an Agent's small edit included, closes it to the Agent
  until a person agrees again.
- When this is built, item 8 of ADR 0095 and item 8 of [ADR 0096](0096-what-came-back-is-read-live-and-marks-the-decision-over-it.md)
  change, and item 5 of ADR 0095 with them: a node may be looked after by an Agent, and a person is asked.
- Who is asked when several people may agree is ADR 0113's (item 7). Who hands over in a Company run for someone else is not said here.
