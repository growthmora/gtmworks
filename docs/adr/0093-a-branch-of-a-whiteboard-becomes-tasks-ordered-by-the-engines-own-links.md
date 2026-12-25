---
status: accepted
date: 2026-12-25
---

# A branch of a whiteboard becomes Tasks ordered by the Engine's own links

A node of a whiteboard becomes one Task by the Kanban board's own form
([ADR 0092](0092-an-agent-draws-a-whiteboard-by-the-right-of-the-person-it-answers.md), items 9 and 10). A plan drawn on a board is
many Tasks with an order between them (#5149). This records what decides that order, where it is kept, and why nothing is made twice.

## Decision

1. **The person sees the list first, and one press makes it.** What would be made is read off the board as it is now, corrected in one
   window, and kept nowhere. Before the press nothing has been written, on the board or in the Engine.
2. **The ends of a branch are its Tasks, and a node with others under it is a heading.** A heading's words go into the description of
   the Tasks under it. Ticked, it is a Task that waits for all of them.
3. **An arrow always means the second waits for the first.** With no arrow, nodes under one heading follow each other as they stand on
   the board; a switch does them side by side. An arrow wins over both. A node left out lets the order through. Arrows that go round
   are named, and nothing is made until one is gone.
4. **The order is the Engine's links between Tasks**, written with each Task as it is made (`parents`), and kept nowhere else. The
   Engine starts what waits for nothing and makes the next one ready by itself. What the Tasks already there wait for is read back from
   the Engine with their status, so going on after a reload gives the links one press would have.
5. **One request makes one Task**, in order, each after all it waits for, so the window can say how far it came and go on. A Task whose
   predecessor was not made is not made: the server refuses it too. At most 50 in one press.
6. **A node is made into a Task once.** The server reads the board before it makes one, takes the requests for one node in turn, and
   sends the Engine a key that is the node's own, so a request after a lost answer finds the Task the first had made. The Engine looks
   a key up before it takes its lock, so the turn is taken in gtmworks's one app process.
7. **A node a person unjoined keeps the id of the Task it was joined to** (`past`), and nothing more, only so that a Task made of it
   later has another key and is a new one.

## Considered options

- **One request for the whole branch.** Rejected: an answer lost would say nothing of how far it came, and fifty Tasks outlast a request.
- **The order kept on the whiteboard.** Rejected: a second copy of what the Engine holds, wrong once somebody changes it there.
- **The Engine's swarm.** Rejected in the ticket: it chooses its own parts and roles, and here a person has chosen them.
- **A key kept in the browser**, as the one-Task form does. Rejected: two people, or one on two screens, would make the branch twice.

## Consequences

- Changing the drawing later changes no Task, and changing a Task no drawing, but for the mark a joined node already has.
- Tasks are linked within one Kanban board. What waits for a node whose Task is on another board is not made, and the window says so.
- A Task made whose join could not be written is found again by the next press on the same Kanban board. Asked for on another board
  instead, it is made there: the Engine looks a key up on one board alone.
- A Task without an Agent is made and waits for one.
