---
status: accepted
date: 2026-12-26
---

# What came back is read live, and marks the Decision over it

A Decision on a whiteboard said what was tried because of it (its Work, joined to Tasks and Plan cards), and nothing of what came of
it: a Task that came back against its reasons left it Agreed for ninety days (#5243). This records where what came back is kept, whose
Decision it marks, and when.

## Decision

1. **Nothing of it is kept on the whiteboard.** A Task's result is the Engine's. It is read with the status that is read already, in the
   same request, as the person who has the board open, and it goes from the page when the Task is taken out of Done.
2. **What came back is a finished Task's result**, or its latest summary where it has none, or that nothing was written; and a complete
   Plan card, with who completed it and when. A Task that failed, is blocked, was archived or is gone did not come back.
3. **It marks the nearest Decision over it, itself when it is the joined node.** A Decision under a Decision keeps its own work from the
   one above, whose list still shows it. A Strategy and a Goal are marked by nothing: they are looked at again on their day.
4. **A Decision needs a look when work was finished after its newest mark** (ADR 0095), while its words are the ones agreed to. This is worked
   out where the state is, and stored nowhere. Keeping it makes a newer mark, so the look goes, and work finished later brings it back.
5. **The Engine says the second a Task was finished in, and the mark its microsecond.** A Task counts as finished at the end of its second: one
   finished in the second a person kept its Decision asks for one look too many, and never one too few. Work whose end nobody can say is
   listed and marks nothing.
6. **A reader who may not open the Task is told that it is finished and when**, for the Decision needs a look for them too, and no word
   of it, its title and its status included. The same holds for an Agent answering them. A Task with no Agent is shown by who made it (`kanban_cards`),
   which the server may now read for an Agent's call, those columns alone; until then an Agent was told that every such Task could not be read.
7. **When the work cannot be read, no mark comes or goes.** The page holds on to whether a piece of work was finished and when, not to its
   words, and says that what came back could not be read.
8. **An Agent looks a Decision over only when a person asks.** An outline says how much came back in one phrase; the results come with the read
   of one branch, on lines of their own mark (`|`), so they are not taken for the node's details (`>`). The Agent proposes and the person decides.
   Under a Goal or a Strategy handed over to it, the main Agent looks over and decides what it agreed to, once
   [ADR 0101](0101-the-main-agent-agrees-to-a-decision-under-a-strategy-a-person-handed-over.md) is built.

## Considered options

- **A copy of the result on the node, written when the Task ends.** Rejected: a second copy of what the Engine keeps, read by everybody who sees
  the board, and wrong once the Task is opened again.
- **The Engine tells gtmworks of each finished Task.** Rejected: something would run in the background and store a mark, for what a page
  finds in the read it makes anyway.
- **Every Decision over the work is marked.** Rejected: one finished Task would ask for a look at a whole line of choices it says nothing about.
- **A list of the Tasks a person has seen.** Rejected: Keep it already says that the person looked, and when.

## Consequences

- The read of a Task's words is a part of gtmworks's plugin (`gtmworks-plugin/cards.py`, `words`). An Engine whose plugin is older answers
  without them, and the page says that what came back could not be read.
- A person who keeps a Decision a moment before their page shows a Task that has just been finished has kept it without that Task. It was finished
  before the mark, so it marks nothing; it stands first in the list.
- The page asks for 600 letters of each Task and an Agent for 4,000; the rest is on the Task. What a page holds is not sent to it again.
