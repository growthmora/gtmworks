---
status: accepted
date: 2026-11-29
---

# A Card's Business line is its Engine tenant, and the Project leaves

Omar's decisions of 2026-11-29 (vault gtmworks decision 0092, a grill of nine questions). It changes vault decision 0090, where a Project is the name a Card's work goes under, and replaces an earlier decision, which kept a Company's lines in its knowledge only.

Built by spec #1050 (#1157–#1165): a Card's line is its `tenant`, the lines are the Company's shared Skills, and the word Project has left the product. Writing a Company's own lines is its install's work, not the product's.

## Context

- A Company may split its target by line: one for the whole Company and one for a line alone. The board, Lead's Cards and the monthly Diagnosis knew no line.
- Read in the pinned Engine (Hermes v0.23.0):
  - A Kanban task has one `tenant`, set when it is made; no route changes it after (`plugins/kanban/dashboard/plugin_api.py`).
  - The dispatcher starts a worker with `HERMES_TENANT` set to its task's tenant, and a task the worker makes takes it when none is given (`hermes_cli/kanban_db_dispatch.py`, `tools/kanban_tools.py`).
  - The Engine's own Projects (`project_id`, `hermes_cli/projects_db.py`) live in each profile's own `projects.db`; a task naming a Project its maker's profile does not hold has the link dropped silently (`kanban_db._resolve_project_link`); they anchor a task to a code repo's worktree.
  - A worker on one board never sees another board.

## Decision

1. A Card's Business line is the Engine's `tenant` of the Card. The word Project leaves the product: work with a start and an end is a Card with Cards under it (the Engine's parents).
2. A Card with no tenant is work for the whole Company. A Company with no Business line sees nothing new.
3. What a line is (its audience, Offerings, prices and currency, rules, language, look, monthly target and measure) is one of the Company's shared Skills in the Engine. gtmworks stores no line (ADR 0033). An Administrator makes and edits a line in a Business lines section of the Company's settings, which writes that Skill; Lead may fill in its detail when asked in a Conversation. The board's filter and New card offer the lines read from those Skills, never a typed name.
4. Lead picks a Card's line from the request and the lines' Skills when no Card hands one down, and asks one question first when it is unsure.
5. A person may change a Card's line after it is made. The Engine has no route for it, so gtmworks's Engine plugin changes the tenant and writes a comment on the Card naming the old line, the new one and the person, so every correction is counted.
6. Until a line's number has a definition of its own (#1304), each line's Skill names its Odoo products and the Analyst splits ad spend by campaign, writing beside each line's number that it is provisional. [ADR 0112](0112-a-target-is-a-number-a-person-sets-on-a-figure-gtmworks-reads.md), decided and not built yet, ends this: a line's monthly target becomes a Target, and what is counted as the line's own is picked.

## Considered options

- **A line and a Project together in the tenant (`line/project`).** Rejected: both would be inherited, but every Agent must write the shape right and every filter must split it, for a Project nobody uses since decision 0090.
- **A gtmworks table beside the Card.** Rejected: against ADR 0033, and an Agent neither sees it nor hands it down.
- **The Engine's own Projects.** Rejected for the facts above: per profile, dropped silently, made for repos.
- **One Engine board per line.** Rejected: Lead and the Analyst must see both lines.

## Consequences

- The measure: two weeks after the feature reaches Omar's install, at least 90% of the Cards any Agent made sit under their right line, right meaning no correction comment and not left for the whole Company while belonging to a line; Omar checks 20 random whole-Company Cards. The first Diagnosis gives every number for each line and for the whole Company.
- A Card cannot belong to two lines. Shared work (the Facebook Page, Odoo) is whole-Company work.
- Changing a Card's tenant is a write the Engine's own routes lack; it is proven again on every pin bump.
