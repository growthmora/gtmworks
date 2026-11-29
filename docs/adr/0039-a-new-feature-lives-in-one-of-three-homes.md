---
status: accepted
date: 2026-11-29
---

# A new feature lives in one of three homes

Omar's decision of 2026-11-29 (vault decision 0093), after he asked whether gtmworks can borrow every Hermes feature as it is and add its own, such as marketing posts on the board, as a plugin. It carries the rule of [ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md) forward to features that do not exist yet.

Numbering: merged as ADR 0038 in #1045; another record took 0038 the same day ([a Card's Business line is its Engine tenant](0038-a-cards-business-line-is-its-engine-tenant.md)), so this one is 0039.

It says where a feature is built, not when: [ADR 0036](0036-the-move-onto-hermes-ends-at-a-count.md) item 4 stands, and no spec for a new feature is opened before the move onto Hermes ends.

## Context

- ADR 0033 says what Agents do and keep lives in the Engine, and gtmworks stores only what is about people. It was written for what existed. It does not say where something new goes when the Engine has no such feature and the thing is not about people.
- Until now that case had two answers: ask Hermes's maintainers, or leave it out. Before ADR 0033 it had a third, which is what the move is undoing: build it in gtmworks's database and keep it in step with the Engine. From 2026-11-17 to 2026-11-26 the tables grew from about 76 to 89 that way.
- Read in the pinned Engine (Hermes v0.23.0):
  - a plugin registers tools an Agent calls natively, hooks, and a section of an Agent's system prompt (`hermes_cli/plugins.py`);
  - a plugin carries its own routes on the management listener and its own store; the Engine's Kanban board is itself built so (`plugins/kanban/dashboard/`);
  - a Kanban task has fixed columns (title, body, assignee, status, priority, tenant) and no free fields (`hermes_cli/kanban_db.py`).
- gtmworks already ships one plugin inside each Engine: the main Agent's tool that makes an Agent, with a route and marks of its own (spec #865, [plugin-tool](../engine-probes/plugin-tool.md)).

## Decision

Anything gtmworks has or adds lives in one of three homes:

1. **A feature the Engine has is used as it is.** gtmworks draws its screen and stands in front of it as the gatekeeper. It stores nothing of it.
2. **A new thing about Agents' work that the Engine lacks is built inside the Engine, in gtmworks's own plugin.** Its tools are the plugin's, called by the Agent natively. Its data is kept by the plugin in the Engine. gtmworks reads and writes it through the plugin's own routes and draws its screen. gtmworks's database holds none of it.
3. **A thing about people is gtmworks's own**, in its database: who they are, their Role, what they may see, who wrote, who approved.

A feature that mixes them is split by fact. For a marketing post: its caption, platform and image are about the work and live in the plugin; who approved it is about a person and lives in gtmworks.

Hermes's maintainers are asked only for what a plugin cannot do.

## Considered options

- **A table in gtmworks's database for the new thing, with a sync to the Engine.** Rejected: it is the copy this move removes, and an Agent could reach it only through a tool described in a Run's instructions and read back from the reply, the mechanism ADR 0033 ended.
- **Only ask Hermes's maintainers.** Rejected as the first answer: there is no date, and the Engine offers a supported way to add it ourselves.
- **A fork of Hermes that carries the features.** Rejected: on 2026-11-29 Hermes's main branch was 15 398 commits ahead of the pinned release, about 280 a day.

## Consequences

- gtmworks's plugin grows from one tool into the home of gtmworks's own features of work. It is product code and is tested like the rest.
- A plugin runs inside the Engine and loads when the Engine starts. A fault in it can stop that Company's Engine, so the install proof starts an Engine with the plugin and uses each of its tools.
- A plugin leans on the Engine's insides. Each bump of the Engine pin runs the plugin's probe again and the install proof with it.
- A Company's plugin data is in its Engine's volume: it is backed up, restored and removed with the Engine.
- How the plugin reaches every profile of a Company, and not only the main Agent's, is not settled here: the probe of #1039 answers it.
- What gtmworks already stores about work, such as a Card's publishing date ([ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md) item 2), is not moved by this decision.
