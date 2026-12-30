---
status: accepted
date: 2026-12-15
---

# An Agent works a Plan board as a board member, as itself

Amended by [ADR 0106](0106-a-board-admin-lets-one-agent-manage-one-plan-board.md) (#5563): a board's Admin can let one Member Agent manage one board, so it makes automation rules there (item 1), and its rule may mention an Agent of the board (item 5).

Omar's decision of 2026-12-15 (vault decisions 0201 to 0205, a grill of twenty-seven questions in five rounds). It replaces the line "an Agent never works on it" of the Plan board, and item 2 of vault decision 0121 that [ADR 0045](0045-the-plan-board-is-an-add-on-a-container-behind-gtmworkss-gate.md)'s context carries. Not built yet; spec #3414 carries it. Until it lands, the code, `GLOSSARY.md` and the tests describe today's board.

## Context

- Today an Agent on a Plan board is only mentioned: the worker starts its Run with a grant good for the mention's card and board, acting for the Member who mentioned it, while the Run lasts; its tools read the card and the board and comment (`lib/engine/gtmworks-plugin/plan.py`, `lib/plan-board-agent.mjs`, `addons/plan-board/routes/agent.mjs`). No tool makes, moves or changes a card.
- A Company's Agents work its Trello board with Trello's own MCP server: they make cards, write descriptions, attach files and move cards. Omar's review of their drafts stalled there and moved to a side prototype.
- Omar, asked whether an Agent should only make and version its own draft cards on boards with a drafts feature: no, it should be able to control the cards in full, as in Trello; and on how: the Agents themselves join as members and get permissions as members, exactly as in Trello; a board's Admin picks the Agents it wants exactly as it invites people.
- Trello has no permission narrower than the Board role (its board prefs, read with REA on 2026-12-04); its way to keep a list for one person is an automation rule that moves a card back.

## Decision

1. **A board member is a person or an Agent.** A board's Admin (or a Member, where the board lets Members add members) adds one of the Company's Agents shown to them, as a Member or an Observer, never an Admin; it joins at once. An Agent is never a Guest and never a Company Member, receives no notification and makes no automation rule.
2. **An Agent's reach is its member row alone.** Company editing, Company and public visibility and public commenting never apply to it. The Add-on checks the member row, the Board role, the Agent being active and the Plan board being on inside the write's own transaction, so removing, archiving or deleting the Agent, or turning the Plan board off, ends its reach at once, even for a call already past the gate.
3. **A member Agent acts as itself, in any Run.** One key per Company lets its Engine's gtmworks plugin call gtmworks's Plan board route naming the Engine profile the tool runs in; gtmworks maps the profile to the Agent. An Agent's terminal runs in the work sandbox ([ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md)), so a profile cannot speak as another, and no per-Agent credential is handed over or revoked. Inside a mention's Run on a board it is a member of, the Agent acts as itself; the per-Run mention grant, acting for the person who mentioned it, stays for boards it is not on. That grant is item 2's one exception, limited to the mention's card and board; removing, archiving or deleting the Agent, or turning the Plan board off, ends an open grant at once too.
4. **Its tools are a member's acts over the Add-on's own routes**, so the Add-on's rules, activity, notifications, live updates and automation treat an Agent's act as a person's, with the Agent named as the actor. No second set of rules is written for Agents.
5. **No lock beyond Trello's.** What an Agent may do is its Board role. A list kept for one person is kept by the board's automation (the triggers "by anyone except <a member>" and "by <a member>" are added for it), and by the Agents' own instructions (ADR 0020). A Run that a rule started is never the cause of another Run: an act done in it sets no rule's "mention an Agent" going, that rule's or another's, while the rule's other actions still run (a rule's own actions already set no rule going). An Agent's comment that mentions another Agent starts no Run either. So a chain of Runs is at most one Run deep after the act of a person, a Routine or a Task, and no rule or mention, alone or across rules, loops into endless Runs.
6. **A card an Agent writes is a Plan card**, kept in the Add-on's schema (ADR 0045 item 2); its writing work, the Run with its steps and cost, stays in the Engine (ADR 0033). This differs from [ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)'s example of a post's caption in the plugin: the Plan board is the people's board, and what reaches a person there is a card like any other.
7. **Nobody overwrites a description unseen.** A save, a person's or an Agent's, names the text it opened, and a save over a newer text is refused with that text.

## Considered options

- **Drafts as a board feature, an Agent making and versioning only its own cards.** Rejected by Omar: he wants Trello's full control.
- **Every Agent on every board by itself.** Omar's first answer, replaced by his later one: the Admin picks.
- **A credential per Agent, handed to its profile.** Rejected after review: it must be retried when the Engine is down, renewed after a profile reset and revoked with the Agent, while the checks of item 2 already end a reach.
- **Widen the per-Run mention grant.** Rejected: a Routine's or a Task's Run has no mention, and the grant acts for a person, so the activity would name the person, not the Agent.
- **Let Agents reach the board through the outside assistant's route, as a person.** Rejected for the same reason: the act would be the person's.

## Consequences

- `GLOSSARY.md`'s "Plan board", "Plan card" and "Board role" change in the spec's pull request.
- Member rows, activity, notifications and automation name either a person or an Agent.
- The Company's key to the Plan board route is a secret of its Engine's environment.
