---
status: accepted
date: 2026-12-01
---

# The main Agent manages the team through the plugin's tools, for an Administrator

Omar's decision of 2026-12-01 (vault decision 0098, spec #1124). It carries [ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md) to the main Agent's power over the team, and it is the second exception to item 4 of [ADR 0036](0036-the-move-onto-hermes-ends-at-a-count.md), as the Team chat was the first.

## Context

- Omar asked the main Agent, on his first real work in gtmworks (RS Academy, 2026-12-01), to remove an Agent and add an Analyst. It made the Analyst, and then told him it could not give it the Apps he had connected, remove an Agent, change another Agent's settings or do a job in their Conversation. His words: "I do not like an Agent that tells me it cannot."
- His own Hermes can do all of it because it runs its terminal on his machine, with every key, for one owner. A gtmworks Agent's terminal runs in the Company's Work sandbox, which holds no key and cannot reach the Engine's own files ([ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md), ADR 0033). That limit protects the keys, and the person asking is not always Omar.
- The Engine offers a plugin tools an Agent calls natively, a section of its system prompt, and its own data ([ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)). gtmworks's plugin already runs inside each Engine: it makes an Agent for an Administrator (#865, #884, #1056).
- An Agent's settings, its model, Fallback model, thinking effort, learning mode and instructions, are its own profile's in the Engine, written by gtmworks's screens ([ADR 0016](0016-the-engine-profile-is-the-agent.md), [ADR 0036](0036-the-move-onto-hermes-ends-at-a-count.md) item 2).

## Decision

1. **The main Agent's power over the team is gtmworks's plugin tools inside the Engine.** They are registered on the main Agent's profile alone, beside the make tool, and act on the Company's profiles with the Engine's own functions. The Work sandbox and the Agent's terminal are not involved: the tools need no key and reach the Engine's files because they run in the Engine, where the terminal never does.
2. **An Administrator asks in a private Conversation with the main Agent.** The tools work only in a session gtmworks marked as an Administrator's, the gate the make tool uses (ADR 0041). In any other session, a Team chat included, a tool refuses with a reason the Agent can say: an Administrator asks for this in a private Conversation with the main Agent.
3. **A settings tool changes one setting of one Agent**: its model, Fallback model, thinking effort, learning mode or its instructions. It writes the Agent's own profile inside the Engine, in the shape gtmworks's settings screens write, and answers the value before and after. The list of settings it may write is the screens' list, `lib/agent-settings.mjs`; the plugin ships a copy written from it at build, and a test holds the two equal. A key the install's managed configuration holds for every Agent (ADR 0040) is refused with that reason.
3a. **A give tool gives one App the main Agent has, or every one, to one Agent or to every Agent, and the make tool gives a new Agent every one** (#1135), by the same code, as the probe of a copied App measured on the pinned Engine (`docs/engine-probes/copied-app.md`). An App signed in with a header key or a command server's keys is copied with the keys its entry names, inside the Engine, and works for that Agent; a command server starts in that Agent's own work folder. An App with a browser sign-in is given as its entry only, never its token: two profiles sharing one refresh token keep it only while the vendor keeps it, and with one that rotates it, either profile can lose the App for good. That Agent waits for the Administrator's own sign-in, offered under the main Agent's reply in the same Conversation with the Apps screen's sign-in for that Agent. An App the Agent already has on is left with its own sign-in or keys. The answer says which Apps work and which wait for a sign-in, and names no key. The Apps screen's own rule, that turning an App on for another Agent asks for its sign-in or key again, is not changed.
4. **The plugin's section of the main Agent's prompt names the team tools**, so it finds them whatever its own instructions say.
5. **Every act is in the Activity log with the Administrator's name.** The plugin keeps, in its own store in the Engine, which tool, the session it was asked in, the Agent it touched and what changed. gtmworks reads it as it reads the Agents the main Agent made: at once while the Conversation is open, and by the existing slow pass otherwise. From it gtmworks writes the Activity log's own `agent_setting_changed` row, or for an App given the Apps screen's `app_connected` row marked as given (and as waiting, for a browser sign-in), with that Administrator as its actor, so the chat and a settings page never disagree. gtmworks's database gains no table for it, and an instruction's text is never kept in the record.
6. **It is an exception to ADR 0036 item 4**, by vault decision 0098, together with the Team chat ([ADR 0037](0037-an-agents-team-chat-is-the-engines-bot-chat.md)). The move onto Hermes had said no new feature before it ends; this one is built first because it is the first thing that stopped Omar in real work.

## Considered options

- **Let the main Agent do it with its terminal.** Rejected: the terminal runs in the Work sandbox, which holds no key and cannot reach the Engine's files. Giving it either would undo the separation that protects every key (ADR 0033, ADR 0018).
- **Give gtmworks's web server a new route the main Agent calls.** Rejected: the Engine's network cannot reach the install, and the Agent holds no credential of gtmworks; the Administrator's session inside the Engine is the gate, and the tool runs where the profiles are.
- **Keep each act in gtmworks's database and write it from the app.** Rejected: the act happens inside the Engine, and a new table and a sync would copy what the Engine already holds (ADR 0033, ADR 0036 item 3).
- **Record an act for a refused call, or an unchanged value.** Rejected: no act was carried out. Only a change the Engine kept is one.

## Consequences

- The main Agent's plugin grows from one tool into the home of its power over the team; a fault in it is inside the Engine, with the limits ADR 0039 names. The install proof starts an Engine with the plugin and uses each tool.
- The plugin leans on more Engine internals: the profile's model is written by the Engine's own `_write_profile_model` (the call its dashboard's profile route makes), and its config and soul by the writer gtmworks's screens use. Each bump of the Engine pin runs the plugin's probe again.
- The settings list of the plugin and the screens is held by a test; a setting added to one without the other fails CI until `node scripts/plugin-settings.mjs write` writes the plugin's copy.
- An act is in the Activity log within a Run's lifetime while its Conversation is open, and within the slow pass's five minutes otherwise.
- The same rules reach the team tools the next tickets of spec #1124 add: a refusal names why, a change is in the Activity log with the Administrator's name, and nothing is kept outside the Engine.
