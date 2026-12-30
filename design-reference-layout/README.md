# The new layout: approved prototype

Approved by Omar on 2026-12-18, after ten build rounds and ten reviews in Open Design. The final review scored 9 of 10 in each of its five dimensions (`CRITIQUE.md`). This is the reference for the whole product's new layout: the shell, Chats, Inbox, Agents, Work (the Plan board in all its views and Kanban), Settings and every other page. It is the only reference in the tree: the older `design-reference-*` folders have left it (`design/README.md`). The vault decisions behind it are gtmworks 0218 (ClickUp-like density, one Work page, English and dark only) and 0219 (this layout, the rounds and the build plan).

Open it: `python3 -m http.server -d design-reference-layout 8800`, then `http://127.0.0.1:8800/app/index.html`. At 1440 × 900 it is the desktop; at 390 × 844 (any width up to 720 px) it is the phone. **On 2026-12-30 its words changed and its screens did not (#5601):** the sample data is in English with made-up names, and Lead's word matching for Arabic sentences, with the notes about it, is gone, since the product asks the Agent. The figures in `NOTES.md` and `CRITIQUE.md`, the md5 sums among them, were measured before that.

Nobody edits it; `(cd design-reference-layout && sha256sum -c SHA256SUMS)` proves it. A change needs a new approval.

## What is in it

| Path | What it is |
| --- | --- |
| `app/`, `system/` | The prototype: plain HTML, CSS and JavaScript, no build step. `system/tokens.css` and `system/motion.css` hold its tokens and motion; `system/data.js` its seed data. The `app/rN-*.js` files are the rounds' layers, each loaded after the ones before it, so a later file can change an earlier one: read behaviour in the running page, not in one file. |
| `NOTES.md` | Each round's notes, written by the builder: what changed and what was measured. "Round 10" is the last and describes the final state, its checks included. |
| `CRITIQUE.md` | The final review: scores, what holds each dimension at 9, the remaining Fix, Quick win and Missing items, each with its screen, element and exact change. The build fixes them. |
| `rounds/` | The briefs: `BRIEF.md` (the rules every round kept) and `ROUND-2.md` to `ROUND-10.md`. `ROUND-8.md` opens with the role rules, taken from `GLOSSARY.md`. |
| `inventory/` | What must not be lost, read before the rounds started (2026-12-17) from the lab fork of gtmworks: `FEATURES.md` (every control of the app), `PLAN-BOARD-OPTIONS.md` (the Plan board options FEATURES leaves out), `AGENTS-HERMES.md` (every Agent and Engine surface, and the 102 Hermes capabilities against what gtmworks shows), `TRELLO-GAPS.md` (what `design-reference-plan-board/` has and the code did not). Their `file:line` references point at that fork; check each line against `main`. |

## Using it

- Change the person with the "View as" strip: Omar (Administrator), Mona (Manager), Karim (Contributor), Nour (Viewer). The strip is a tool of the prototype, not a feature to build.
- Every screen has an address (`#/chats`, `#/inbox`, `#/agents`, `#/plan`, `#/kanban`, `#/conversations/c1`, `#/settings/providers` and so on); a view of the Plan board keeps its filter in `?filter=`.
- The prototype keeps its state in memory and resets on reload. Outside services (a video, a file picker, a real clipboard, a sent email) are simulated.

## Where this copy is not the rule

The screens are kept as approved, but for the words changed on 2026-12-30 (above). The spec and these decisions win where they differ:

- **Removed on purpose, stays removed** (gtmworks decisions 0201 and 0206): the Drawer, Inbox and Planner of the Plan board, Split screen, the Plan board's own Personal Settings, Switch accounts and Switch to a Company (the Company switcher does it), Labs, Privacy and Help (help is gtmworks's support page). The prototype shows some of them; they are not built. "Log out of all" lives in Your account.
- **Held Hermes capabilities** keep the ADR that holds them (0021, 0036, 0040, 0042, 0062); the prototype names it on each held row.
- **Two new things wait for their own tickets** (decision 0219, wave 3): a sentence to Lead on a board's views (the change listed card by card, then Apply, then Undo), and Lead's suggested next step on each figure in Numbers (Approve sends it to Inbox; the figure then shows its progress). The prototype's word matching for both stands in for the main Agent; the product asks the Agent.
- **Sample data:** names, figures and files are made up for the prototype.
