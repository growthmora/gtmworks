---
status: accepted
date: 2026-11-29
---

# The Engine holds every Agent's tools once, and every Agent has sub-agents

> Amended by #4758 (2026-12-24): item 2's list gains the Agent's voice, `tts.edge.voice`. The Engine's own default voice makes no sound for Arabic, and a managed key would take the choice from the Agent, so gtmworks writes the voice when it makes a profile, and at the worker's start into a profile that names none. A voice someone chose, and a profile on another speech provider, are only read; one whose voice was removed is given it again, so an Agent that should speak with the Engine's default names it.

Omar's decision of 2026-11-29 (vault decision 0094), on the probe of #1039 ([the record](../engine-probes/profile-setup.md)). It carries [ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md) and [ADR 0036](0036-the-move-onto-hermes-ends-at-a-count.md) item 3 to the profile's settings: what is the same for every Agent is the Engine's, held in one file, and gtmworks polices none of it.

## Context

- gtmworks kept every Agent's profile "set up" by writing the same things into each profile and checking them again, for as long as the install ran: six worker loops, two of them every two seconds, and five tables. None of it was about people, and all of it was a copy kept in step by hand ([spec #1054](https://github.com/omarabdo516/gtmworks/issues/1054)).
- The probe of #1039 ran the pinned Engine with the install's managed configuration and measured, on 2026-11-29, that:
  - a managed `platform_toolsets.api_server` is every profile's list, a profile's own write of it saves nothing, and an Agent's own Apps' MCP servers still join its Runs beside it and no other profile's;
  - managed `approvals.unattended_mode`, `bot_desktop.auto_start` and `skills.auto_load` hold on every profile, one made in the Engine's dashboard and one made by gtmworks's make-Agent tool included;
  - a managed `skills.external_dirs` is ignored, and the shared folder is a profile's own line;
  - no setting of a profile's own, by the dashboard's route or written straight into its file, turns sub-agents off for one Agent once the list is managed.
- The sub-agents switch (#29) was a per-Agent choice whose two stored columns only existed to pick a variant of that list. With the list held once, the choice has no shape left, and the team's Agents should work alike.

## Decision

1. **The Engine holds, once for every profile, what is the same for every Agent.** The install's managed configuration (`scripts/engine-managed.yml`, mounted where the Engine reads its managed scope) names:
   - the tools every Agent gets, for the Run API's platform (`api_server`) and for `cli`, the platform a board worker and a team chat turn use: the fixed list of `lib/agent-toolsets.mjs`, sub-agents included, with gtmworks's own plugin's toolset beside it;
   - the tools no Agent gets;
   - running code unattended, and a board worker's dangerous command (`approvals`);
   - the Screen starting by itself (`bot_desktop.auto_start`);
   - the Company knowledge loaded in every session (`skills.auto_load`);
   - the Work sandbox's terminal, which was already there.
   A managed list replaces a profile's own, and no profile write changes a managed key.
2. **gtmworks writes only what is an Agent's own, once, when its profile is made:** its Run key and its start folder (and, with the Company's shared folder, the line that reads it and the lock on the shared Skill). Nothing writes a tool list, an approval, a Screen setting or an auto-loaded Skill into a profile any more. The one exception is the update to this release (#1074): a profile the release before had made but not yet pointed at the shared folder is given that line and lock once, by the first start after the update, from the list the update's cutover took, and never again.
3. **Nothing is policed.** The worker has no loop that reads or corrects a profile's tools, and no record of whether a profile's tools were confirmed is written by that check. A change an Administrator makes by hand in the Engine's own dashboard is left as he set it.
4. **Every Agent has sub-agents.** The per-Agent switch, its route and its two stored choices leave the product. The Engine has no switch of its own for one profile once the list is managed.
5. **No migration drops anything.** The database keeps the previous release's record functions, the switch's function and its columns (ADR 0023). Two writers that record a profile as made, without the sub-agents choice, are added.

## Considered options

- **Keep writing and checking each profile.** Rejected: it is the copy ADR 0036 item 3 ends, it talks to every Engine every two seconds while nobody uses the install, and the probe shows none of it is what keeps an Agent safe (an Agent's terminal, files and code run in the Work sandbox, so it cannot change its own profile).
- **Keep the per-Agent sub-agents switch and a per-Agent tool list.** Rejected: a managed list is every profile's list; a per-Agent list would mean giving up the managed one for the whole install, or policing each profile again.
- **Depend on a profile's own lines being right.** Rejected: a profile made in the Engine's dashboard, or one whose line an Administrator removed, would then be half set up. The managed file holds the same for every profile, the default one included.

## Consequences

- One file says what every Agent gets; reading it is enough, and `tests/agent-toolsets.test.mjs` holds it to the module.
- An Agent's Apps still mean something: its MCP servers are its own config and join its Runs beside the managed list, and no other Agent's do.
- A write of a managed key in the Engine's dashboard answers and saves nothing; an Administrator who wants one Agent to have another tool changes the install's managed file.
- The switch for sub-agents leaves: every Agent has them, and spends a subscription or key faster when it hands work to a child.
- The worker's "Agent tools" loop leaves; the register loses its line. The previous release's functions and columns stay until a removal spec, on Omar's yes, drops them.
- The probe is run again at each bump of the Engine pin, with `cli` named as its record asks.
