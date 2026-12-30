---
status: accepted
date: 2026-12-08
---

# The Kanban board is Hermes's own, drawn exactly, for Agents only

Omar's decision of 2026-12-08 (vault decision 0152, a grill of eleven questions in two rounds). His words: «الماركتنج بورد دي هيكون اسمها الكانبان بورد. وهتكون هي طبق الأصل من الكانبان بورد بتاعت هيرميز. وهي هتكون مخصصة للأيجنس يعني مش هكون فيها البابليش أو كده.» His aim, in the grill: «زي ما انا بشتغل عليها علي Hermes بالظبط لكن فقط بشكل gtmworks».

It replaces item 2 of [ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md) (the board is the Engine's Kanban board, with a Member Assignee and a publishing date added) and what is left of [ADR 0013](0013-the-board-shows-six-columns-over-the-stages.md). Not built yet; a spec carries it. Until it lands, the code and its tests describe the Marketing board.

## Context

- Today's board (`app/c/[slug]/[[...section]]/board.tsx`, `lib/board-columns.mjs`) groups the Engine's eight statuses into five columns of gtmworks's own (Waiting on you, Ideas, Planned, In progress, Done), adds a Member Assignee and a publishing date (`public.kanban_cards`), and has Board, Calendar and List views.
- The content calendar and people's own work moved to Trello (vault decision 0146), and the Engine's Kanban is for Agents only (vault decision 0121).
- The pinned Engine's Kanban page (Hermes v0.23.0, `plugins/kanban/dashboard/dist/index.js`, `plugins/kanban/dashboard/plugin_api.py`), read on 2026-12-08:
  - eight columns in the Engine's order; archived Tasks behind "Show archived";
  - on a task: priority, skills, workspace, a per-task model, goal mode, parents and children, attachments, comments, events, the worker log and runs; notifications to the Engine's messaging platforms;
  - search, filters by tenant and assignee, lanes by profile, a bulk bar, drag and drop, a board switcher, orchestration settings and "Nudge dispatcher";
  - a Trash zone that deletes a task for good;
  - no date on a task anywhere, and an assignee is always an Engine profile, never a person;
  - no identity on a write: a comment is recorded as "dashboard".
- Measured on the live install on 2026-12-08: the Engine board of the Company in use has never held a task; on every install together, 2 Cards carry a publishing date and 1 is given to a Member, all on the Agents Test Company.

## Decision

1. **gtmworks draws an exact copy of Hermes's Kanban page**, in gtmworks's look and in both languages, behind gtmworks's gate. Every feature, column, field, control and rule of the pinned Engine's page is there, and behaves as Hermes's does, except that a Task's Business line is chosen and filtered as [ADR 0038](0038-a-cards-business-line-is-its-engine-tenant.md) requires: the New Task control and the board's filter offer the lines read from the Company's Skills, never a typed name. The words are **Kanban board** («الكانبان بورد») and **Task** («مهمة»); Card leaves the product's words.
2. **The columns are the Engine's eight, in its order**: Triage, Todo, Scheduled, Ready, In progress, Blocked, Review, Done. The "Waiting on you" column, Ideas, Planned and gtmworks's grouping go. The "Waiting on you" page stays: the Tasks that wait on a person's answer or Review.
3. **Hermes's rules hold, including those gtmworks had refused**: a Task has a priority and every field Hermes has, and a Task may be deleted for good as Hermes deletes it. This reverses vault decision 0065 items 3 ("no priority") and 10 to 11 (archive only).
4. **Nothing about publishing.** The publishing date, the Calendar and the List leave the board.
5. **A Task is given to an Agent only.** The Member Assignee and "Assign to me" go.
6. **Who does what** (gtmworks's Roles on Hermes's page, which has none):
   - Agents work the Tasks.
   - A Member who may write makes a Task for an Agent, answers its question, reviews it, comments, moves and archives it, and uses every other control on the page.
   - Deleting a Task for good, and making or deleting a board: an Administrator or a Manager.
   - The orchestration settings: an Administrator.
   - A Viewer reads.
   - gtmworks writes the person's name on what they write, as ADR 0033 item 2 did for a Review, and the Activity log keeps every act, a delete included.
7. **"Recurring task / مهمة متكررة" is named "Routine / روتين" again**, so that «مهمة» means only a Task.

Hermes's calls in the grill, reversible:

- A Task's notifications to messaging platforms are shown as Hermes shows them, for the platforms the Engine has connected.
- The 2 publishing dates and the 1 Member Assignee are dropped, not moved; `public.kanban_cards` keeps only who made a Task.
- The board's address becomes `work/kanban`, and `work/board` sends there.

## Considered options

- **Open the Engine's own Kanban page (`/c/<slug>/hermes/kanban`) to every Member.** It is the exact copy at no build, and the install owner already opens it. Rejected: it is in English only, it has no Roles, so a Viewer could write and anyone could delete for good, and it writes no one's name.
- **Keep gtmworks's five columns and its publishing fields beside Hermes's.** Rejected: the board is for Agents, the calendar is on Trello, and Omar wants Hermes's board as it is.
- **Copy Hermes but keep archive only.** Offered; Omar chose Hermes's rules, the delete included, with the delete limited to Administrators and Managers.

## Consequences

- A person can now delete work for good: a Task's comments, files and Runs go with it and cannot be restored.
- People no longer have a place in gtmworks for their own work or dates until the Plan board resumes (vault decision 0146); that work is on Trello.
- The board follows Hermes: what a new pinned Engine adds to its Kanban page is added to gtmworks's copy.
- Done when, two weeks after the spec's last ticket merges, Omar works on a Company's Kanban board in gtmworks and finds nothing Hermes's page has that it lacks (each gap becomes an issue), and at least 10 Tasks are done by Agents on that board.
