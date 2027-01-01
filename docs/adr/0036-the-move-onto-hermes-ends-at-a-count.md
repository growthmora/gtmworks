---
status: accepted, item 1 amended by ADR 0115
date: 2026-11-27
---

# The move onto Hermes ends at a count, and gtmworks keeps no setting Hermes lacks

Omar's decisions of 2026-11-27 (vault decisions 0081, 0082, 0083 and 0084, a grill of nine questions). It carries [ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md) to its end and supersedes its item 3 (Channels) and the bullet of its item 4 that retires gtmworks's settings screens.

> Item 4 has one exception by [ADR 0037](0037-an-agents-team-chat-is-the-engines-bot-chat.md) (Omar, 2026-11-28): an Agent's team chat is built before the move ends, as its last piece, because it is what lets the Good morning machinery and the Handover leave.

> Item 4 has a second exception by [ADR 0043](0043-the-main-agent-manages-the-team-through-the-plugins-tools.md) (Omar, 2026-12-01, vault decision 0098): the main Agent runs the team from an Administrator's private Conversation, through gtmworks's plugin tools, and each act is in the Activity log with the Administrator's name (spec #1124). The Team chat's exception above stands.

> Item 1 is amended by [ADR 0115](0115-the-screens-run-on-the-persons-device-as-one-app-over-the-api.md) (Omar, 2026-12-31): gtmworks's screens become one app that runs on the person's device, and an installed program is built. Hermes Desktop is still not given to a team, and the gatekeeper stays in front.

Corrected on 2026-11-27, the day it was written, after the code was read for the specs: there is no tools level to set (every Agent has had one fixed set of tools since #391); the Company's default model and learning mode are held in the Engine's shared space, and gtmworks stores only each Agent's choice to follow the Company or not, while the Fallback model is the one such setting with a table and a worker loop of its own; and the code and Hermes do not disagree about keys. No decision of Omar's changes.

Nothing here is built yet. The code, `GLOSSARY.md` and the tests describe today's product until each spec lands; a spec changes the glossary terms it touches in its own pull request.

## Context

- Omar asked for the simplest shape that loses no power: Hermes is the base, and gtmworks is an interface that works on that base, with people, their Roles and their invitations kept apart from it.
- ADR 0033 set the rule (what Agents do and keep lives in the Engine; gtmworks stores only what is about people) and an order of work. It set no line that says the work is finished, and it left Channels and the removals open.
- Read on 2026-11-27, at `1030d559`, by a sub-agent and not checked line by line; each spec counts its own part again before it is built:
  - `supabase/schema.sql` holds 89 tables and 512 functions. By what they hold: people and access 15, the install's own plumbing 5, the old Conversation record 14, the old board 17, Channels 11, features ADR 0033 item 6 removes 9, copies of what the Engine stores 14, unclear 4.
  - `worker/index.mjs` runs 18 loops; about 8 exist only to keep a gtmworks copy in step with the Engine.
  - Sixteen facts are kept both in the database and in the Engine with a sync between them, a Conversation's messages and a Company's model settings among them.
- Read in the pinned Engine (Hermes v0.23.0), the same way:
  - Hermes has no Company. A profile owns its settings, keys and model and inherits nothing from another profile; a new profile can be made as a copy of an existing one (`hermes_cli/profiles.py`, `hermes_cli/web_routers/profiles.py`).
  - A sign-in held in the root profile's credential pool is lent to every profile that holds none of its own for that provider (`hermes_cli/auth.py`, `agent/credential_pool.py`), and gtmworks already keeps a Company's subscriptions there, once. An API key is a value of one profile's own environment, which no other profile reads, so gtmworks writes it to the Company's shared space and again to each Agent's profile (`lib/engine/providers.mjs`). Whether an API key can be kept once is not known; a probe settles it.
  - Hermes has no switch for one model of a provider, no route that reorders credentials or switches one off, and no way to rename a credential after it is added.
  - The Hermes Desktop App is a shell over the same server: it keeps no record of its own, signs in with the one credential Hermes has, and sends a chat turn over `/api/ws` on the dashboard listener (`apps/desktop/`, `hermes_cli/web_routers/chat_ws.py`).
- Production on 2026-11-26: no Channel message ever.

## Decision

1. **The team's interface is the browser.** gtmworks stands where the Hermes Desktop App stands: its own screens, calling Hermes's own API, with the gatekeeper in front. No installed program is built, and Hermes Desktop is not given to a team: Hermes signs in one owner, so the gatekeeper's server is needed either way. A person who wants an icon installs the site from the browser (`app/manifest.ts`).
2. **Every Hermes setting is drawn in gtmworks and saved straight into Hermes**, through the API Hermes's own dashboard uses, with no copy and no sync (vault decision 0081). The settings screens gtmworks draws stay. The Engine's own dashboard is the install administrator's, for rare technical pages (#915).
3. **The move is done when all four hold:**
   - the database holds only the tables about people and the tables that run the install; any table beyond those is written down with its reason;
   - no fact is kept both in gtmworks and in the Engine with a sync between them;
   - the worker has no loop whose job is to copy from the Engine;
   - the speed targets of vault decision 0071 still hold.
4. **No spec for a new feature is opened until then.** The specs already filed run in their order, and defects are fixed as usual.
5. **Channels leave the product.** The screen goes and its code is deleted. If a team asks for a group chat later, it is built on the Engine in a simpler shape.
6. **A table is dropped only on Omar's yes to the removal spec that names it**, after a full backup that was checked. Each removal has two stages: the code is switched off, then the tables are dropped ([ADR 0023](0023-a-change-the-previous-release-cannot-run-against-is-staged.md)). There are up to four: the old board, the old Conversation record, Channels, and the features ADR 0033 item 6 removes.
7. **gtmworks edits the Engine's own code in three places and no more**, at the Engine's start (`scripts/engine-template.yml`): the work sandbox's file sync (#393), and the two that let a Company hold several ChatGPT accounts and go on with the next when one runs out (#618, #621). Each is offered to Hermes's maintainers, from Omar's account and only after he has read the request. An edit Hermes takes is removed here.
8. **A Company-wide setting is an action, not a record.** For the default model, the Fallback model, the learning mode and any other setting gtmworks writes into every profile for the Company, the Administrator picks a value and gtmworks writes it into every Agent's profile at that moment, keeping nothing. Each Agent's page shows its real value, read from the Engine. A new Agent starts as a copy of the main Agent.
9. **gtmworks invents no setting for Agents' work that Hermes does not have.** One that is really needed is asked of Hermes's maintainers. Two leave now: the switch for each model of a Provider, and renaming a Provider after it is added (renaming was kept by vault decision 0086 on 2026-11-27; see Exceptions to item 3). The order of accounts and switching one off stay, carried by the edits of item 7.

Technical calls of the grill, put to Omar in its closing summary and confirmed with it:

- A Conversation's Runs stay on the Run API (port 8642), the listener built for a server that calls Hermes, which spec #864 is designed on and Probe A measured. `/api/ws` is built for one person at one program.
- A Provider's API key is kept once, where every profile of the Company reads it, instead of a copy in each Agent's profile, if a probe finds such a place in the pinned Engine. If it finds none, keys stay in each profile, with no table of them in gtmworks.
- A new Agent is made a copy of the main Agent by writing the main Agent's values of those settings into its profile, not by the Engine's own clone: a clone also copies the Skills folder, and a local Skill then hides the Company's shared one (`lib/engine/providers.mjs`).
- gtmworks keeps one row for each Agent, holding only what is about people: its Look, who talks to it, who asked for it. The rest is read from the Engine.
- The record behind connecting an app stays: it says which person started the sign-in, which the Engine does not keep.
- The copies of Routine runs and the guard records for revoking a standing permission go; a screen reads the Engine when it needs them. *Corrected on 2026-11-29 (#1033): the guard records stay; see the note below.*
- The order: spec #864, ticket #846, Channels, the features ADR 0033 item 6 removes, the copies of what the Engine stores, then the drops.

## Considered options

- **Give the team Hermes Desktop, or a copy of it in gtmworks's look.** Rejected: Hermes has one credential and no Roles, so everyone who signs in is its owner; a copy would be a third piece to install and update on every machine, and about 2 400 source files to follow at each Hermes release.
- **Keep a Company's settings in the database and copy them into each profile.** Rejected: it is the sync this decision ends, and its tables and worker loops stay for it.
- **Remove the three edits to reach an unmodified Engine.** Rejected: the several-accounts feature is Omar's own and works. The simpler route is that Hermes carries it.
- **Keep Channels until a team uses them** (ADR 0033 item 3). Rejected: after spec #864 they would be the last place that keeps messages in gtmworks and the last copy of the old Run code, for a feature nobody has used.
- **Send a chat turn the way the Desktop App does**, over `/api/ws`. Rejected for now: that socket serves one interactive client on the listener that holds every power, and the Run API is measured and already carries the design of spec #864.

## Consequences

- A team has no group chat with Agents. People talk in a Card's comments on the board, and each person in their own Conversation.
- No Agent follows the Company by itself. One changed alone stays changed until the Administrator applies the Company's value again, and applying writes over each Agent's own choice; the screen says so before it is confirmed.
- Model menus list every model of the connected Providers, so they are longer. A Provider's name is given and changed by an Administrator, beside its order and its switch (vault decision 0086, #940).
- Each bump of the Hermes pin checks the three edits again, and the Engine still refuses to start when the text one of them edits has moved.
- Requests to Hermes's maintainers are public and carry Omar's name.
- No new feature reaches the team until the four conditions hold.

## Note, 2026-11-29: the guard records of a standing permission stay (#1033)

The technical call above that the guard records for revoking a standing permission go was wrong. They stay, as exceptions to item 3: the Engine's settings route replaces the whole list of standing permissions and has no versioned write, so two writes at once lose one of them. `agent_permission_revokes` holds the Agent while one revoke reads and writes the list, so no other revoke of it runs and no Always allow gtmworks delivers is handed to the Engine meanwhile (since 2026-12-01, #1125: a Conversation's Always allow takes the same hold while it is delivered, is refused with a try-again line while a revoke holds it, and a revoke waits for one being delivered) (an Always allow saved outside gtmworks between the revoke's read and its write can still drop that entry, ADR 0009, #503); `agent_permission_revoked` keeps each entry a revoke took out, and when, so a grant older than that revoke names no one and is never written back by a later one. Both go when the Engine can remove one entry, or writes the list with a version. The copies of Routine runs still go (#1030, #1035).

## Note, 2026-11-30: where each of the three edits is offered (item 7)

Read on Hermes's repository on 2026-11-30. None of the three is in a release yet, so all three stay.

- **The work sandbox's file sync (#393, `scripts/engine-ssh-sync-files.sh`).** Three pull requests there add the same `terminal.ssh_sync_files` key, all open: NousResearch/hermes-agent#145271, #148791 and #159464. They are other people's; gtmworks opened none.
- **A second ChatGPT account from a dashboard sign-in (#618, `scripts/engine-codex-accounts.sh`).** Offered from Omar's account on 2026-11-27 as a comment on NousResearch/hermes-agent#139678, with the cause, what the edit does and an offer of a pull request. No maintainer has answered.
- **The Owner's order, an account switched off and the record of a move (#621, `scripts/engine-pool-order.sh`).** The same comment names the first two as gaps (the order changes only from the command line; an entry cannot be switched off without removing it). The record of a move is asked for nowhere. Open work there touches the same code: NousResearch/hermes-agent#145786 (a profile's own order) and pull request #141386 (a stale writer no longer puts an old order back).

Read in the pinned v0.23.0 and not run: the pool can already take one entry out of rotation by its id until a given time, and bring it back (`agent/credential_pool.py`, `mark_exhausted_and_rotate` and `reclaim`), which is how a plugin in Hermes's own catalogue parks an account (NousResearch/hermes-agent#136665). Whether gtmworks's plugin can switch an account off that way, so that part of the third edit goes without waiting for Hermes ([ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)), is a probe's question. It is not opened here.

## Note, 2026-12-01: the register has no table left undecided, and the count (#1100)

The last ticket of the move (spec #1089) settles the five tables the register held `open`, and records the three decisions of vault decision 0096 (Omar, 2026-11-30):

- **A Conversation has no model of its own.** It runs on its Agent's model: a Run names no model, the choice leaves every screen and route, and the two columns that kept it are switched off (#1095). *Superseded by [ADR 0111](0111-a-conversation-may-run-on-a-model-and-a-thinking-level-its-manager-picks.md) (#5604): a Manager or an Administrator may pick a model for their own Conversation, on the Engine's session; gtmworks still keeps none, and the columns stay off.*
- **The main Agent is fixed.** It is the Agent on the Company's own profile, always: "Make it main" leaves the screens, the database refuses to move the mark and to remove that Agent, and an install whose mark had moved puts it back in one Activity log entry (#1096).
- **Removing an Agent deletes its profile in the Engine.** Its memory, Skills, Routines, keys and every Conversation with it go; what stays is the Activity log's record and the removed Agent's name and face wherever history draws them. The Engine answering that it removed the profile, or that it has none, lets gtmworks remove the Agent; any other answer leaves it as it was (#1099).

The register ([docs/register.md](../register.md), #1033) counts the end of the move: **97 tables**, 22 about people, 8 that run the install, 8 written exceptions, 59 switched off and waiting for their removal specs, none open, and 30 switched-off columns; **9 worker loops**, 2 that push to the Engine, 3 that check and correct, 1 that serves the Activity log, 1 that drives Runs and 2 that copy from the Engine, both in the exceptions below.

The estimate of about 27 tables left in the database, given on 2026-11-29, was low: the move leaves 38 (the 22 about people, the 8 that run the install and the 8 written exceptions), and the other 59 wait for their removal specs (item 6).

The count has moved since, as each removal spec drops its group (item 6). On 2026-12-03 the old board's 14 tables were dropped after a checked backup (spec #1290, #1296), so the register counts **83 tables**, 45 of them switched off and waiting for their removal specs; the 38 the move leaves are unchanged.

The archive loop, "Conversation archive marks", is gone with #1098 after its first check passed on the pinned Engine: archiving or restoring one session and twenty answered in 4 to 150 ms, the slowest act 193 ms against the 2 s a save in Settings is held to ([session-archive](../engine-probes/session-archive.md)). It is not in the exceptions below.

Removing an Agent reaches switched-off tables only through the database's foreign keys onto `hermes_agents`; gtmworks's own code touches none of them (#1091). Thirteen keys do (fourteen until `work_cards`'s left with its table, #1296): nine cascade and delete the removed Agent's rows (`agent_access_requests`, the two of `agent_change_proposals`, `agent_profiles`, `channel_agents`, `good_morning_results`, `invitation_agent_access`, `routine_results`, `routine_runs_open`), and four set its id to null and keep the row for the history that reads it (`agent_rules`, `channel_runs`, `good_mornings`, `lead_made_agents`). They stay until their tables go: each key leaves with its table in that table's removal spec (item 6), and dropping one sooner would be a schema change the previous release has to survive (ADR 0023) for rows nobody reads. The register names each key with its action beside its table, and its check fails when one is added, removed or changes its action without the register (#1107).

## Exceptions to item 3

Item 3's first condition lets the database hold a table beyond people and the install's plumbing only when it is written down with its reason; this is that record. Each entry leaves this list when Hermes carries what it keeps. Every table and worker loop, these among them, is on the register (`supabase/register.json`, shown in [docs/register.md](../register.md), #1033), whose check fails on a table or a loop it lacks, and on a loop that copies from the Engine that this list does not name (#1100).

- **The worker's "Made Agents" loop** (`lib/made-agents.mjs`, `worker/index.mjs`) (#885, #1099). The main Agent makes an Agent with gtmworks's plugin tool inside the Engine, and the loop adds each profile the Engine lists that gtmworks's own list lacks, with its Look and a line in the Activity log; it reads the Engine's list of profiles and copies nothing into the Engine. The reason: an Agent needs its row in gtmworks for what is about people (its Look, who talks to it, who asked for it), and the pinned Engine (Hermes v0.23.0) tells nobody when its tool made one: no hook fires when a profile is made, and gtmworks's plugin makes no call out of the Engine. It goes when the Engine reports a made profile, to a hook or a route the plugin can call, so the row is written from that report.
- **A Provider's record, `provider_order`**, and **the worker's "Provider accounts" loop** (`lib/provider-switches.mjs`, `worker/index.mjs`) (spec #935, #940; vault decision 0086). One row per Provider holds its place in the Administrators' order, whether it is switched on, and the name an Administrator gave it; no credential, token preview or Engine label. The loop gives the order and the switches to the Engine and copies each move to the next account into the Activity log, naming both accounts. The reason: the pinned Engine (Hermes v0.23.0) keeps no "held but not used" state for a credential, reorders its pool from its command line only (`hermes auth priority`), and takes no name at a sign-in, so none of the three can be saved into Hermes. The row and the loop go with the edits of item 7 once Hermes takes the requests. Naming and renaming a Provider stay (vault decision 0086, which takes renaming out of item 9's removals). The old names table, `provider_names`, is kept with its rows, unread, for the removal spec (item 6).
- **The worker's "Agent pauses" loop** (`lib/agent-pauses.mjs`, `worker/index.mjs`) (#5938, [ADR 0105](0105-a-pause-holds-what-no-person-started-and-an-early-alert-takes-the-place-of-a-ceiling.md)). A Pause is the Engine's own stop; of gtmworks's own starters only the one of a Plan board rule's mention reads this copy. The loop keeps, in `agent_pauses`, only what is about people: who paused, when and why, for the line every screen shows also while the Engine is away, one Activity log line of each press and lift, and the Administrators' alert. A press in gtmworks is kept as it is made; the loop is for the main Agent's own, in a Run no screen follows, and for one a screen could not keep. It goes when the Engine tells gtmworks of a press and a lift.

## Exceptions to item 4

Item 4 holds back every new feature's spec until the move is done. A spec opened before then is written here with the decision that opened it.

- **Spec #1365, the Plan board** ([ADR 0045](0045-the-plan-board-is-an-add-on-a-container-behind-gtmworkss-gate.md)), opened on 2026-12-04 as an exception by vault decision 0121: Omar's team moves its daily board into gtmworks, so the team and the Agents work in one place.
