---
status: accepted
date: 2026-12-27
---

# An Administrator lets a Routine use one whiteboard, by a standing permission

Ticket #5427. It amends point 3 of [ADR 0092](0092-an-agent-draws-a-whiteboard-by-the-right-of-the-person-it-answers.md), by which a Run that no
person's message started is nobody's and has the shared boards alone.

## Context

- A plan stands on a private board: Decisions, the Tasks under them and what came of each. A Routine that looks over it each week could not
  open it, so every look needed a message from the person.
- A Routine's Run has no person in it. Whoever may change the Routine, or what it reads, would steer whatever right it is given.
- Hermes keeps what an Agent may do without asking (`approvals.tools`, `command_allowlist`), by tool. It knows no board, no Member and no Role.

## Decision

1. **A standing permission is one Agent, one kind and its target, its limits, the Administrator's own words, and the Routines they picked.**
   One kind is built: a whiteboard, to read, or to read and write. It lives in gtmworks's database, because it is what a person allowed. The
   Engine is given the answer to one call and keeps nothing.
2. **Only a person signed in to gtmworks as an Administrator gives one, for a board they may read.** The functions that write it refuse the
   Company's key, an Outside assistant and an Agent acting in a person's name. An Agent is told of a permission and can ask for none.
3. **In a picked Routine the Agent acts on that board by the giver's right, as the permission limits it.** It reads the board with what
   came of its work, and with "Read and write" it adds, edits, moves, folds and joins. It never deletes, archives, renames or tidies, and
   no tool agrees to, keeps or stops a node, as before. On every other board, and in every other Run, point 3 of ADR 0092 stands.
4. **A Routine alone.** The plugin says which Routine a Run is from Hermes's own record of the fire. A chat, a Team chat, a Task, a webhook's
   Run and a Run of the API are never one; a picked Routine started by a webhook, or by any words from outside, is not one for that Run.
   A sub-agent is its Run's.
   One that gtmworks starts once the Routines it starts after have finished ([ADR 0099](0099-a-routine-that-starts-after-others-waits-with-hermess-own-gate-and-run-now.md))
   is the Routine's own: the one sentence it is started with is gtmworks's, and an Administrator chose those Routines.
5. **It is held to what the Routine ran when it was allowed.** The plugin makes a print of its instructions, Skills, script, watched page, folder,
   where its result goes and the Routines it starts after (`routine_prints.py`). Both the print the Run began with and the one of now must be
   the allowed one. A script gtmworks itself writes counts by the choice behind it, so an update of gtmworks ends no permission. A Routine that
   changed is refused until the giver, whose right it uses, allows it again.
6. **Every call is asked of the database and no answer is kept.** So taking it back ends it for a Run that is going, and a gtmworks that does
   not answer is a refusal. It ends by itself when its giver is no Administrator any more, when the board's maker
   takes the board from their sight, and with its board or its Agent.
7. **The giver is told once for a Run that changed the board, and once that a Routine changed; the Activity log has one line for a Run and a
   board.** They say who, which Routine and how many nodes, and none of the board's words.

## Considered options

- **A setting on the Routine, in the Engine.** Rejected: an Agent changes its Routines by its own tool, so it could widen its own right.
- **Sharing the board with the Company.** Rejected: it opens the board to every Member to let one Routine in.
- **Holding it to the Routine's id alone.** Rejected: whoever changes the instructions would inherit the Administrator's right.
- **A permission for the Agent everywhere.** Rejected: anyone who talks with it could then read a private board through it.
- **Keeping an answer for the length of a Run.** Rejected: a permission taken back would go on until the Run ends.

## Consequences

- What the Agent reads there it may remember and say to whoever talks with it, and its Routine's runs are read by whoever sees the Agent. The page
  says so, by name, before a permission is given. Those pages are not locked.
- Words on the board or on a page it reads can still steer the Agent to anything the permission allows. That is why the page asks for only the
  Routines that need the board, and why nothing is deleted.
- The status and result of joined work are read as the giver. The Engine's own `kanban_show` gives any Agent any Task by its id already, so a Task
  joined to be read opens nothing new.
- The file of gtmworks's own script is not compared. An Agent cannot write it: its file tools work in the Work sandbox (ADR 0020), and its
  scheduling tool takes no script.
- Changing a Routine by one letter closes the board to it until the giver looks. Its name, schedule and model are not part of the print.
- The letters of a print are kept in the database, so a change to how it is made ends every permission; one test holds one print by its letters.
- A Run whose end the Engine never tells has its line in the Activity log a day later.
