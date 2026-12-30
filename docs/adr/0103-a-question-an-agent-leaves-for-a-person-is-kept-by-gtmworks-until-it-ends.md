---
status: accepted
date: 2026-12-30
---

# A question an Agent leaves for a person is kept by gtmworks until it ends

> Extended by [ADR 0107](0107-an-outside-assistant-leaves-its-person-a-question-that-only-the-person-answers.md) (2026-12-30): an Outside assistant leaves its person one too, and a message it wrote in the person's name answers none (item 6).

An Agent that needed a decision ended its reply with it in plain words. The question then stood in one chat, among everything else the
Agent wrote, and the work stopped there until its person read that chat again (#5559, one part of #5541). The Engine's own question
(`clarify`) serves a person who is there: it holds the Turn open, ends with it, and is lost when the Engine starts again. A board
Task's block (`kanban_block`) serves a Card. This records where a question for a person who is not there is kept, and what an answer is.

## Decision

1. **gtmworks keeps it, in one table (`agent_questions`).** What is asked of a person, by whom, and what they answered is about
   people ([ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md)), and the Inbox that shows it is
   gtmworks's own. The row holds only what the Agent gave the tool: the question, up to three facts, two to four answers, its pick with
   one reason, and the day it closes if it has one. No message of the chat is copied. The chat's record holds the question's id alone.
2. **The Agent leaves it with a tool of gtmworks's plugin (`gtmworks_question`), by the right of the person whose message the Turn
   answers** ([ADR 0092](0092-an-agent-draws-a-whiteboard-by-the-right-of-the-person-it-answers.md)). gtmworks reads whose message that
   is from its own record. A Turn that is nobody's (a Routine, a webhook, a board Task) and a sub-agent's leave none, and the tool says
   what to do instead.
3. **Silence is never a yes.** Without an answer a question waits, or closes at the end of the day it names with nothing done. Any other
   end is refused by the tool's route and cannot be written in the table. The sentence the card shows for it is gtmworks's own, never the Agent's.
4. **An answer from the Inbox is the person's own message.** It is sent to the chat the question came from, in their name, with the
   question whole, and starts a Turn there or waits in the chat's queue. It has their
   own right, unlike a press on an Agent's page
   ([ADR 0086](0086-a-press-on-an-agents-page-is-the-persons-message-and-no-administrators-right.md)): that page is the Agent's to draw
   and may show other words than it sends, while gtmworks draws this card and shows every word before the press.
5. **A yes is for the words that were read.** An answer carries the version its card showed. The Agent may write its question anew: the
   version goes up, and an answer to the earlier one is refused and shows the new words. One answer at a time is let through, under one
   key, so two browsers send one message. While it is on its way the Agent cannot change, withdraw or close the question.
6. **An answer in the chat counts too.** The Agent closes the question in the Turn that answers that person's own message, sent after
   the question's words were written, and in no other. A message that waited in the queue behind the Turn that asked closes nothing.
7. **As a Turn begins the Agent is told what waits on its person**, and once of each question whose day passed. The main Agent is told
   of every Agent's. The words of a question are told only in the chat it was left in and in that person's own private Conversation. In
   any other chat, where others may read what the Agent says, it is told how many there are
   ([ADR 0072](0072-an-administrator-reads-every-conversation-in-their-company.md)).
8. **What is said in a private chat stays there.** A Team chat's readers see that its question was answered or withdrawn, and not what its
   person said in another chat or why the Agent took it back. Its words are changed only by a Turn of that Team chat.
9. **A question an Agent still writes in plain words is found, and never kept (#5560).** Under what waits, the Inbox has one closed line
   for the person's own chats whose last finished reply ends on a question, a day to thirty days old, read from the Engine each time it
   opens. It is no part of what waits or of its count. Only which reply its person marked as not needed is kept, by that message's
   number, on their Conversation's row. A read the Engine refuses is said as that, and never as none.

## What happens at the edges

| Case | Result |
| --- | --- |
| Its person is a Viewer now | They read the card and can put it off; an answer is refused, since a Viewer sends nothing |
| Its person left the Company, or may no longer see the Agent | It is in no Inbox and nobody can answer it; it is there again if they come back |
| The Agent or the Conversation is deleted | The question goes with it |
| The Conversation is archived | The question waits, and its answer brings the chat back, as any message there does |
| gtmworks stops while an answer is being sent | After five minutes a private chat's own record of who wrote each message says whether it went, and the question is answered if it did. Where nothing says so (a Team chat keeps no such record), the card names that answer and offers it again alone, under the same key, which starts one Turn; no other answer goes after it, and its day closes nothing |
| The Engine does not hear what gtmworks tells it as a Turn begins | A question whose day passed is told of once, so that Agent may never be told; its person's Done has it |

## Consequences

- The day a question closes is worked out as it is read, so no worker loop closes it and a stopped worker delays nothing.
- "Tomorrow" puts it off on the server until nine the next morning in the reader's own time; one that closes before then cannot be put off.
- Nothing of Hermes changes: no patch, no fork, and its own question keeps its time limit.

## Considered and refused

- **Holding the Engine's own question open for days.** It keeps a Turn open, and a restart ends it.
- **A board Task for each question.** It would put a private chat's words on a board that every Member reads.
- **A mark on the message in the Engine's session.** The Inbox would read every session of every Agent to list what waits on one person,
  and a compaction rewrites the rows.
