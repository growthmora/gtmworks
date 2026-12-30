---
status: accepted
date: 2026-12-26
---

# Whether a node is agreed to is worked out from its last agreed words

A Goal, a Strategy or a Decision on a whiteboard was words with no owner: nobody could tell what a person had settled from what an Agent
had only written, nor when to look at it again (#5241). This records what is kept of an agreement, and what is not.

## Decision

1. **What is kept is a mark: each time a person agreed to a node, kept it or stopped it.** A mark holds who, when, how, and the node's
   title, details and level as they were (`public.whiteboard_marks`), beside the whiteboard's own rows and gone with them. A mark's words
   are never written over.
2. **A state is worked out, and stored nowhere as a word of its own.** Proposed, Agreed, Needs a look and Stopped come from the
   newest mark, the node's words now and the reader's day, in one place for the page and for an Agent (`lib/whiteboards/agreement.mjs`).
   So a change by anybody, by any way, turns Agreed to Proposed with nothing told to do it, and the same words back, by Undo or by hand,
   are Agreed again under the same name and day.
3. **The same words** are the same title, level and details, a ticked to-do aside. Where a node stands, its colour, its link and its fold are
   no words of it.
4. **Stopped is of the node, not of its words.** It stays stopped whatever is written in it, until a person agrees to it.
5. **The owner and the day are the newest mark's.** Taking a mark back brings the earlier owner and day with no second record. Keeping a
   node leaves its owner; who keeps it owns it only when its owner is no longer in the Company. An owner has no right by it, and nobody is
   sent anything.
6. **The day is compared where it is read.** Each reader's own calendar day is held to the day kept, so nothing runs in the background,
   and two readers in two time zones may be told differently for some hours.
7. **A person agrees to the words they saw.** The page sends them with the number of the newest mark it holds; the database holds the
   board, compares, and keeps nothing when they differ. The person and the time are the database's own, never the page's.
8. **Only a person marks.** An Agent has the right of the person it answers to the words of a board (ADR 0092), and not this one: the
   database refuses it, for an agreement nobody pressed is none. It reads each state, who and when, and may ask for one state alone.
   [ADR 0101](0101-the-main-agent-agrees-to-a-decision-under-a-strategy-a-person-handed-over.md), decided and not built yet, lets the main
   Agent mark a Decision under a Goal or a Strategy a person handed over to it.
9. **Marks come with the board.** Words that repeat those of the mark after them, or the node's own, are left out of the answer, so what is
   agreed and not changed since costs its names and days alone.
10. **A copy of a board has no marks.** Nobody agreed to anything on it.

## Considered options

- **A state kept on the node, set by a press.** Rejected: every way a node's words change (the page, an Agent, a paste, Undo, a turn taken
  back) would have to remember to set it, and one that forgot would leave words nobody read as agreed.
- **A mark kept as a fingerprint of the words.** Rejected: what was agreed before could not be read again.
- **A history of every change.** Rejected in the ticket: what was between two agreements was agreed to by nobody.
- **A state worked out by the database as the board is read.** Rejected: it does not know the reader's day, and the page has to know the
  answer as the person types.
- **Undo as for a change of the map.** Rejected: the board's Undo takes back what this person did to the words, whoever marked them since;
  a mark is taken back by its own person, only while it is the newest.

## Consequences

- An Agent's answer uses the Engine's day, held to one that is today somewhere; the page uses the browser's.
- A person who left the Company stays named on what they agreed to, and owns nothing: the board tells which of its people are still there.
- Marks grow with each press and are not thinned; one node's are its words times how often it was looked at.
- Changing the words by which two details count as the same (3) would change the state of nodes nobody touched.
