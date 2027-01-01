---
status: accepted
date: 2026-12-31
---

# The Inbox is one page of what is asked, what is stuck and what was done without its reader, and the bell opens it

What is asked of a person stands in several places: the four lists of the Inbox, the bell, a Whiteboard and a Team chat. What is
stuck, what the Agents did by themselves and how far the work has come stand together in none. This records what the Inbox holds, what
a person is told and what is left out, and what rings a phone (Omar, 2026-12-31, #5541).

**Decided, not built yet**, but for the question an Agent or an Outside assistant leaves
([ADR 0103](0103-a-question-an-agent-leaves-for-a-person-is-kept-by-gtmworks-until-it-ends.md),
[ADR 0107](0107-an-outside-assistant-leaves-its-person-a-question-that-only-the-person-answers.md)) and the closed line of chats that
ended on one (#5560), and what Agents changed outside (item 10, #5939).

## Context

- Decisions already send things to the Inbox and leave its shape open: what an Agent asks to be agreed to, and what the main Agent
  agreed to alone ([ADR 0101](0101-the-main-agent-agrees-to-a-decision-under-a-strategy-a-person-handed-over.md)); what a stuck Agent
  asks ([ADR 0102](0102-a-numbers-page-figure-is-read-by-gtmworks-and-an-agent-reaches-every-other-source-whole.md)); what the main
  Agent did with its team, and what a Member asked for beyond their Role
  ([ADR 0104](0104-the-main-agent-manages-its-team-by-itself-and-a-person-who-asks-it-has-their-own-roles-right.md)); Hermes's
  proposals of Routines ([ADR 0105](0105-a-pause-holds-what-no-person-started-and-an-early-alert-takes-the-place-of-a-ceiling.md));
  the report of a new team
  ([ADR 0110](0110-a-companys-main-agent-builds-its-team-from-the-craft-and-a-company-is-made-inside-gtmworks.md)); a change to a
  Target, and a figure behind its own ([ADR 0112](0112-a-target-is-a-number-a-person-sets-on-a-figure-gtmworks-reads.md)).
- The Inbox's lists are Waiting on you, Mentions, Board updates and Done. The bell holds the Plan board's notifications and the Alerts
  with a count of its own, so a colleague's words on a card are counted twice. A Proposed node of a Whiteboard is in neither. gtmworks
  opens on the main Agent's Team chat.
- On a board that a team of Agents works every day, they act far more often than a person can read. An App that loses its connection
  mostly has it back within the hour.
- A browser its person turned on gets every Alert, an Agent's answer, a mention in a Team chat and the Plan board's notifications
  (`lib/push-devices.mjs`), and nothing says whether it is a phone's or a computer's.
- Read in the pinned Engine (Hermes v1.1.0):
  - Hermes has an Inbox of its own (`cron/inbox.py`, `gateway/session_inbox.py`). A finished Routine's run is filed there as a chat of
    its Agent's profile, read or unread, and can be gone on with. It knows no request, no answer and no person who is asked.
  - Its proposals of Routines (`cron/suggestions.py`) wait in each profile, five at the most, until each is accepted or dismissed.
  - It keeps, for each tool of an App, whether the tool's maker marks it as only reading. One with no mark counts as one that may
    write (`tools/mcp/handlers.py`).
  - A Permission request nobody answers ends as not allowed after `approvals.timeout`, five minutes unless it is set.
- The Activity log has no kind for an Agent's call of an App that changes something outside.

## Decision

1. **One page, in one order, on a computer and on a phone, and gtmworks opens on it.** First the figures: today's sales and leads, and
   the month so far against its Target with the pace it should have by today. Then one line that counts what is stuck, who is working
   and what was done without the reader, and leads to each. Then three parts: **Waiting on you**; **Stuck**, with who is working as one
   closed line under it; and **Done without you**. The figures are the Numbers page's own, shown by the reader's Role, and lead to it.
2. **Waiting on you holds everything asked of this person, in one shape**: who asks, what is wanted in one sentence, up to three facts,
   and its answers. A Decision also says what is expected, the day it is judged and how it is undone. What joins:
   - a Goal, a Strategy or a Decision to agree to, and a change to a Target;
   - publishing, spending, a price or an offer, and a message to a named person, until an Administrator hands the kind over;
   - a Left question, and a Task's question or Review;
   - Content submissions, several as one request that opens Review content;
   - a sign-in, a Routine that Hermes proposes, and what a Member asked for beyond their Role;
   - an Alert this person can end, and the one at 80% of a subscription with the Pause beside it;
   - a Permission request, for as long as the Engine waits;
   - a colleague's mention, until it is opened.

   What item 9 rings for stands first, then what stops work or has the nearest day, then the oldest.
3. **A Strategy comes as one request**, its Proposed Decisions inside it line by line and all ticked. One press agrees to the ticked
   ones, and may hand the Strategy over (ADR 0101, item 2). One that was unticked stays Proposed: no work starts from it, and it is
   asked again only in new words. A Goal's own Decisions come with the Goal the same way.
4. **A yes covers the words that were on the screen.** A closed request and the pop-up offer Agree only where their one sentence says
   the whole of it. Publishing, spending, a price or an offer, and a message to a named person are agreed to from the open request
   alone, which shows the amount and who it reaches. For a few seconds an answer can be taken back before it is sent.
5. **Stuck holds what is stopped and waits on somebody else, and says on whom.** What waits on the reader is in item 2 alone. A matter
   of the server stands here with whoever runs the server, and after a day with no answer it becomes a request to the Administrators.
   An App that lost its connection stands here, and raises its Alert, only after an hour.
6. **Done without you tells four kinds, and no more**: what reached people outside or spent money; a Decision the main Agent agreed to,
   kept or stopped; a change in the team, the report of a new one included; and what came of a Decision on its day, or a figure that
   fell behind its Target, with each month's verdict. One line holds one Agent's acts of one kind, with Undo or Stop where it can be
   undone. What the reader has seen folds into one closed line, and what colleagues did on the cards the reader follows is another.
   Everything else is in the Activity log, and nobody is told of it.
7. **The Inbox keeps no copy.** A request and a told line are read from where they live: the Engine's board, Routines and proposals, the
   Whiteboards, the Left questions, the Plan board, the Targets, the Alerts and the Activity log. gtmworks keeps only what is about the
   person: what they put off, and up to when they have seen what they were told. Each part shows what its reader may open, by their
   Role. A request that several people may answer waits on each of them, and the first answer ends it for all, under that person's
   name. An answer reaches whoever asked, and one given in a chat ends the request, as ADR 0101 (item 8) and ADR 0103 (items 4 to 6)
   say.
8. **The bell opens the same list in small, on every page, with the same count.** The count is what waits on the person. What is stuck
   and what was told never raise it. What is newly asked drops under the bell as a pop-up, one at a time, gone by itself after some
   seconds and still in the Inbox. None is shown on the Inbox or in the chat that asked. The panel with the four lists goes, and what
   the person answered stands behind a quiet link at the head.
9. **A phone rings for three things, and by itself for nothing else**: money being spent wrongly, such as an ad past its limit; every
   Agent stopped, by an account with no other to take over or by the main Agent's Pause (ADR 0105, item 4); and customers who cannot
   pay. gtmworks or the main Agent raises it, to the Administrators, at any hour, once until it is answered. No other Alert rings, and
   nothing rings because it waits on somebody. An Agent's answer, a mention and the Plan board's notifications reach a phone only once
   its person turns each on. What a computer is sent stays as it is.
10. **An act outside is written down.** An Agent's call of an App's tool that is not marked as only reading gets a kind of its own in
    the Activity log: the Agent, the App, what was done in words, where to see it, and the yes or the Standing permission behind it.
    gtmworks's plugin keeps it in the Engine the way it keeps an Agent's own saves
    ([ADR 0062](0062-every-agent-learns-by-itself.md)), and item 6 reads it from there. Amended 2027-01-01 (#5939): a call that was
    refused is written down too, with the rule that refused it, and so is one that failed or whose answer never came; the line holds
    what was changed with the values before and after where the App shows them, and the amount where the call names one. It never
    holds a secret, nor the text of a message to a person, only its length and where to see it. It is kept for 13 months.

## Considered options

- **One request at a time, filling the screen.** Rejected: the fastest to answer, with what is stuck and what runs behind a press.
- **What is asked beside a fixed column of how things stand.** Rejected: everything is in sight on a computer, and it is more crowded
  there and three pages on a phone.
- **Everything the Agents did, told.** Rejected: it piles up unread, as a Team chat does.
- **Each Decision as a request of its own.** Rejected: a board that nobody ever answered would ask for dozens of yeses on the first
  day. What is given up is that a person may agree to a Decision they did not read well. That yes publishes and spends nothing (ADR
  0101, item 5), and one press takes it back.
- **The bell for people's words, the Inbox for the Agents' requests.** Rejected: two places to look.
- **A phone that rings for whatever waits on its person.** Rejected: one that rings often is silenced, and the three things with it.
- **Hermes's own Inbox in place of this one.** Not taken: it holds what a Routine said, and neither what is asked nor who may answer.
  It is the home Hermes has for a Routine's whole report, and whether gtmworks opens it for that is #5534's.
- **A table of notifications.** Rejected: a second copy of what each home already says
  ([ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)).

## Consequences

- The Numbers page's reads have to give today, beside the calendar month of ADR 0112.
- The count on every page is read from several homes, the Engine's among them. No page waits for it
  ([ADR 0030](0030-a-screen-never-waits-on-the-engine.md)): it shows what is read so far and fills in.
- What is told is as good as what is written down. A tool with no mark is written down as one that may have changed something. An act
  on an Agent's Screen, or by a command in its sandbox, is not seen by item 10: what holds those is #5538's and #5570's.
- gtmworks has to know a phone from a computer. "When an Agent answers" (#5081), on for whoever turned notifications on, is off on a
  phone until its person turns it on, and a failed Routine, a lost App and an unfinished outside event stop ringing one.
- A Permission request is answered from the Inbox only while the Engine waits. After that the person's answer is a message in its chat.
- The phone is a trial. Two weeks after it is live, how often it rang and how often that was worth it say whether the three things
  stay.
- Not decided here: whether the Inbox and the Numbers page become one place, and who is asked in a Company run for someone else or over
  several Companies (#5547, #5548).
