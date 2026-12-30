---
status: accepted
date: 2026-12-30
---

# A board Admin lets one Agent manage one Plan board, by a permission on its member row

A Plan board that an Agent runs changes shape as the work does: a stage, a button, a handoff. Until now each waited for a person,
because an Agent on a board is a Member or an Observer and makes no rule
([ADR 0068](0068-an-agent-works-a-plan-board-as-a-board-member-as-itself.md)). This amends items 1 and 5 of ADR 0068; the rest of
it stands (#5563).

## Decision

1. **The permission is "Manage this board", for one Agent on one board.** A board's Admin gives it in their own session, on the
   Agent's row of the board's members, and takes it back the same way. It is off for every Agent until then, and only a Member
   Agent can hold it. It is kept on the member row with who gave it and when, so it ends with the row. No Agent, rule, Company
   key or outside assistant gives, widens or asks for it.
2. **It is a short list of acts, never the Admin role.** ADR 0068's "never an Admin" stays true. The Agent makes, renames and
   moves the board's lists; makes rules and buttons, and changes, turns on and off and deletes the ones it made; and changes the
   board's name, its description, the complete status, covers, card counts and card aging. The settings are named one by one, so
   one added later is refused until someone adds it. Members, roles, visibility, commenting, the content reviewer, archiving a
   list and closing or deleting the board stay a person's.
3. **An Agent that manages a board makes automation rules there** (this replaces "makes no automation rule" of ADR 0068 item 1).
   Its rule runs as that Agent, with a board Member's rights, on that board alone: an action that names another board is refused
   as it is saved and again as it runs. The log names the Agent as the maker, and the person who pressed a button.
4. **Its rule may mention an Agent that is a member of the board, and that starts the mentioned Agent's Run** (this narrows
   "an Agent's comment that mentions another Agent starts no Run" of ADR 0068 item 5 to what an Agent writes itself). The Run
   acts as the mentioned Agent. The limit of item 5 holds as it was: an act done in a Run a rule started sets no rule's mention
   going, a due date set in one included, so a chain stays one Run deep.
5. **It is read after the board's lock, in each write's own transaction,** where the Agent's Board role is read. Taking it back
   therefore holds for a call already on its way, with no second mechanism.
6. **Taking it back stops what the Agent made, in the same change.** Each of its rules and buttons that is on stops with "The Agent
   no longer manages this board", and one that was due, waiting or on an open page does nothing. They stay on the board. An
   Admin who turns one on becomes its maker, as for any rule. Removing the Agent from the board or the Company, or making it an
   Observer, ends it the same way. Giving it again starts none of them. A rule that was off stays off, with nothing to stop.

## Considered options

- **Let an Agent be a board's Admin.** Rejected: an Admin changes who is on the board and who reads it, names the reviewer and
  deletes the board. None of that is needed to shape how the work moves.
- **A page of permissions for each Agent, or one permission for a whole Company.** Rejected: a second place to read on every write,
  and a reach wider than the one board an Admin answers for.
- **Let the Agent change any rule on the board.** Rejected: whoever changes a rule becomes its maker, so an Agent's edit would
  quietly turn a person's rule into its own, and could take away the one that keeps a list for a person.
- **Run an Agent's rule as the Admin who gave the permission.** Rejected: the activity would name a person for what an Agent did,
  and the rule would keep an Admin's reach.
- **Leave the Agent's rules running after it is taken back.** Rejected: taking it back would then take back nothing that matters.

## Consequences

- A rule has a maker who is a person or an Agent, and a mention's request names one or the other as who asked.
- What an Agent's rule asked of another Agent is withdrawn with the permission while no Run has started on it. A Run already
  going goes on: it acts as the mentioned Agent, by that Agent's own membership.
- An Agent's button is no person's decision on content: only the board's named reviewer answers a submission.
