---
status: accepted
date: 2026-12-25
---

# An Agent draws a whiteboard by the right of the person it answers, and a node holds the id of its work

A whiteboard ([ADR 0091](0091-a-whiteboard-is-gtmworks-own-on-an-open-canvas-library.md)) was a mind map for people alone. Three
tickets open it: an Agent draws on it (#5051), other things are put on it (#5052), and a node becomes a Task or a Plan card
(#5053). This records whose right an Agent has there, where images live, and what a node keeps of its work.

## Context

- A board belongs to a person and is private until they share it. An Agent works for many people, in one Engine session for
  everybody of a Team chat, and may be told by anyone that they are somebody else.
- gtmworks's plugin already calls gtmworks with the Company's one Engine key (ADR 0072). That key says which Company and which
  Agent asks, never for whom.
- A Task is the Engine's and a Plan card the Plan board Add-on's. Each has its own rule for who reads it.

## Decision

1. **Four tools in gtmworks's plugin, on every Agent** (`lib/engine/gtmworks-plugin/whiteboards.py`): list, read, make, change.
   They keep nothing. Each call goes to `/api/agent-whiteboards`, whose changes pass through `applyChange`, the place the page's
   own changes pass through. One change carries many acts, each refused by itself with a reason the Agent can say, and a key,
   which holds for one Agent, one person and one board.
2. **The right is that of the person who wrote the message being answered.** The plugin says which message the Engine is
   answering, by its id in the Engine's own session (`askers.py`), and gtmworks finds its writer in its own record: in a private
   Conversation by who sent that message, in a Team chat by the author gtmworks itself put on it. The words of a message never
   say who wrote it. Once another person's words are put into the Turn as it runs, the Turn is
   nobody's from then on, and makes no board: whose it would be cannot be told. A Team chat's message with no author is the same.
3. **A Run no person's message started is nobody's**: a Routine, a Kanban Task, a press on a page an Agent made, another Agent's
   message. It reads and changes the boards shared with the Company alone, and a board it makes is shared. In a private
   Conversation such a Run makes none, for the board would be shown to people who may not read the chat. A Routine that an Administrator
   let use one board has that board too ([ADR 0100](0100-an-administrator-lets-a-routine-use-one-whiteboard-by-a-standing-permission.md)).
4. **An Agent never deletes a board for good, shares one or makes one private.** It says where the person does that.
5. **A person is never overruled while they are at it.** Which node each open page is writing in, its words, its note or its link, is told by its own socket and
   held in the memory of the web server; an Agent's change to that node is refused. Which Agent is changing the board is told the
   same way.
6. **One press takes back an Agent's last turn on a board**, its archiving included. gtmworks keeps what each thing was before that turn, for the last
   turn alone (`whiteboard_agent_changes`), and the page plays it backwards as the person's own change. A thing somebody has
   changed since stays, and the page says how many did.
7. **Everything placed on a board is a thing with a kind**, as ADR 0091 item 5 has it: note, shape, text, frame, image and arrow
   beside the mind map's topic, each one file for what it holds and one for how it is drawn. A picture of the board is drawn by
   the browser from the page itself; the server makes none.
8. **An image lives in the install's own storage**, in a private bucket with a folder for each board. No role but the server's
   reads the bucket, and the server gives an image to whoever may read its board. The worker empties the folder of a board
   deleted for good.
9. **A node keeps the id of its work and nothing else about it.** Its title, its status and its people are asked for as the
   reader, from the Engine and from the Plan board, by the rules those already have, all the nodes of a board together and only
   while the page is looked at. A reader who may not open the work is told that and nothing more.
10. **A Task or a card is made from a node by the form each already has.** The board gives it the first words and a key that is
    the node's, so a second press, or a press after a lost answer, finds what the first made. An Agent makes one with the same key
    (#5425): a node with no Task gives it when it is read by its id, the Agent hands it to the Engine's own `kanban_create`, and
    then joins the node to the Task. A person's press and an Agent's so make one Task, whichever comes first, and a node a
    person unjoined has another key. Taking an Agent's turn back is no unjoining: the node is as it was, its key too, so asked for
    again it finds the Task that stayed. An Agent joins a Task that is there and that the person being answered may open, to a node that is joined to nothing; it takes none off.
    In a Run that is nobody's (item 3) it is enough that the Task is there: the node keeps its id alone, and each reader is told of it by their own right.
11. **An Agent reads its place first, then what it needs** (#5240). The first read of a board with a Goal, a Strategy or a Decision
    gives each of those with its id and its summary and counts the rest where it stands, so what is told and what is counted
    come to every node. From there it asks by id, by words, by level, or for what is new since a version. The search is over one
    board's words as the page's own is, marks and forms of alef aside; no index is kept and nothing is summed up by a model.
12. **Every answer ends with the board's version**, the number the board already gives each change, and says to read with it
    first when the talk comes back, for nothing else tells an Agent that a person changed the board between two messages. What is
    new since it comes from the same rows, and comes in one call with whatever else is needed of the board.
13. **An Agent changes the part that changed.** Words once in the details for others, what stands under a heading, a paragraph more:
    each is one act, and gtmworks leaves every other line as it is.
14. **An Agent writes over no words it was not given whole, as they are now.** Titles, details, links and a board's name are held to
    this, and words changed for others are held to the whole lines they stand in; a place, a color, a level and a fold are not, and neither is a delete, which one press takes back. An act that would is
    refused by itself, with the words. What a chat was given, and the titles that were there then, are known to the web server alone, by the chat's own session; a change is
    worked out on the board as it was read: the database refuses one worked out on an older board, and it is worked out again.
15. **A board goes by its title too**, among those the person may read. Two of one title are both named and nothing is done; one
    the person may not read is answered as one that is not there.

## Considered options

- **The Agent's own right, or its maker's.** Rejected: a Member could read another's private board by asking the Agent.
- **Asking the Agent for whom it works.** Rejected: that is the model's word, and the words of a message can lie to it.
- **Keeping what an Agent draws in the Engine.** Rejected: a board is people's, and home 3 of
  [ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md) is where what is people's lives.
- **Keeping a copy of a Task's status with the node.** Rejected: it would be a second copy of what Hermes holds, wrong the
  moment the Task moves, and readable by people the Task is closed to.
- **Refusing every change to a node a person touched since.** Rejected: a colour or a move would cost the Agent a reading, and an edit of one
  part loses nothing of another.
- **Keeping in the database what each chat was given.** Rejected: it would be a record of what the Engine's sessions hold. Forgotten at a
  restart, it costs one refusal that carries the words, and a line that says an earlier version is to be asked for by the Agent.
- **Keeping it in gtmworks's plugin.** Rejected: whether words may be written over is settled in the same step that writes them, on the
  board as it is then, and that step is gtmworks's. The plugin would answer from a board that has moved.
- **A summary of a board kept by an Agent.** Rejected: it would be a second copy, old at the next change.
- **A picture made on the server.** Rejected: it needs a browser there, and would not be what the person sees.

## Consequences

- In a Team chat, what a tool answered for one person stays in the Engine's session for that chat, as all else said there does.
  The next person cannot open that board, but the Agent may still speak of what it read. Drawing something private is for a
  private Conversation.
- Who is writing where, and which Turn became nobody's, are in the memory of the process that serves `/api`: a restart forgets
  them, as it closes the pages' sockets. What a chat was given of a board is there too, for a day: after a restart, or once the Engine
  made the chat shorter and gave it another session, an Agent's first change of words it once read is refused with those words.
- Undo reaches the last turn on a board and only for a day; what came before is taken back by hand.
- A node's status is as old as the last question, eight seconds at the most while the board is looked at.
