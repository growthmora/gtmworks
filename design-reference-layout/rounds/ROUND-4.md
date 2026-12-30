# Round 4: fix round 3, then the Agents and every Settings section

BRIEF.md and the earlier round files still hold. Work on the same `app/` and `system/`; keep what works; new code in new files under `app/`, each under 1,000 lines.

Omar's words for this round (2026-12-17): "There are features in Hermes that were left out … like the Agents' memory and the Agents' screen … there are many strong options in Hermes that we don't want to ignore". The Agents are the heart of gtmworks: people direct them. Their surfaces must feel as finished and as rich as the Plan board's.

## A. Fix everything in critique/round-3.md
Every Fix, Quick win, Missing option and False claim. Measure what you claim.

## B. The Agents: a full home for each Agent
Read AGENTS-HERMES.md part 1 (every gtmworks control) and part 2 (every Hermes capability with its status). Everything marked Shown keeps a home. Everything marked Partly gets its full form. Everything marked Not shown gets a home too, **except** the 9 marked deliberate (by ADR or held for every Agent): show those as read-only rows with their written reason, never as working controls.

Design, reachable from the rail (an "Agents" place, or Agents inside Chats; decide and say why), from an Agent's face anywhere, and from Lead's dock:
1. **The Agent's page**: face and look window, name, role, state, Main badge; tabs Activity, Tasks, Files, Memory, Log, Settings (the details panel's tabs and the Agent page's Settings / Memory / Advanced settings), with every control in AGENTS-HERMES.md part 1.
2. **The Agent's screen**: Wake it, Watch, Take control (with its permission), Done, Close; a live screen in a frame that feels alive.
3. **Memory**: notes as a list with Add, Search, Edit, Forget (Undo), Reset (confirm), what the Agent knows about each person (USER.md), memory on/off, size and nudge settings designed (not raw rows), Company knowledge linked, and the external long-term memory choice (Hindsight, Honcho, mem0, Supermemory) with its setup.
4. **Routines** with every schedule Hermes has: hourly, daily, weekly, monthly, one-time, repeat N times, watcher on a URL or script, script-only, chained jobs, catch-up; per-routine effort, tools and folder; where the result goes (team chat, a private conversation, a Plan card, email); failure alerts; Run now, last result, Edit, Delete.
5. **Tools and permissions**: connected tools (Connect, Disconnect, Sign in), standing permissions (Revoke), approval policy (smart guardian, deny list, the modes) designed and shown honestly, an emergency **Pause / Stop** that works.
6. **Each conversation's gauge**: context used, tokens, cost, Compress; and **Rollback** of an Agent's file edits from its checkpoints.
7. **Learning**: what the Agent learned and when (Skills made or changed, the curator's upkeep), with approve or undo where Hermes allows.
8. **Profiles**: clone an Agent, export and import an Agent or a team.
9. **Webhooks** that wake an Agent, **custom OpenAI-compatible endpoints and local models** under Providers, **Insights** (tool use and activity patterns beside tokens and cost), and the video tool's backend choice.
10. **Plugins**: a catalogue with search and categories; the ones held off show their reason.

## C. Every Settings section, built
Company, Members, Company knowledge, Business lines, Add-ons, Plan board, Agents, Learning, Routines, Apps, Providers, Voice, Tools' keys, Usage, Engine logs and system, Backups, Your profile, Your account, Your voice, About, and Appearance: every control in AGENTS-HERMES.md part 1, each visible only to the role that may see it ("View as"). Plus, from TRELLO-GAPS.md "d/workspace": who may create and delete boards, restrict inviting outsiders, join requests to the Company, members' Last active and their boards, Leave Company, Deactivate a member, Company details (website, description, logo slot), the Company-wide AI switch, export with attachments. "Find a setting" search works across all of it.

## D. Before finishing
Click through everything new at 1440×900 and 390×844 as each role; nothing overlaps, clips, leaves the window or scrolls the page; Esc and focus return work; motion follows motion.css. Update NOTES.md with a "Round 4" section, and the "Where everything went" screen with a table for the Agents and one for Settings.
