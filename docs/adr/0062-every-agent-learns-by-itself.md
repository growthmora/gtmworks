---
status: accepted
date: 2026-12-04
---

# Every Agent learns by itself: the Engine's write approvals are held off for every Agent

Numbering: written as ADR 0046, a number [a private Conversation's Turns run on the Engine's socket](0046-a-private-conversations-turns-run-on-the-engines-socket-and-gtmworks-holds-it.md) held first; renumbered 0062 by #3043. A mention of "ADR 0046" about learning or an Agent's own saves, outside this repository, means this record.

Omar's decision on #1483: it is better to hide the setting and let every Agent learn by itself, always. The learning mode, "Learns on its own" or "Asks
first", is removed. Every Agent saves its notes and writes or improves its Skills by itself, and every save is in the
Activity log.

## Context

- The learning mode was the Engine's two write approvals, `memory.write_approval` and `skills.write_approval`, written
  in each Agent's profile (#938). With either on, the Engine holds a write as a file in the profile's `pending/` folder
  (`tools/write_approval.py`) and waits for someone to approve it with a slash command in a chat.
- The pinned Engine has no route in its management API to list held writes or approve them. gtmworks has nowhere to show
  them, so an Agent set to "Asks first" held its notes and Skills where no one in gtmworks could reach them.

## Decision

1. **Both write approvals are held off by the managed configuration** (`scripts/engine-managed.yml`, mounted at
   `/etc/hermes/config.yaml`), which the Engine applies over every profile's own file. No profile is rewritten: a
   profile that held either approval on is off after the update, and a new Agent starts off whatever the main Agent's
   profile holds. Both keys are on gtmworks's list of held settings (`managedSettings` in `lib/agent-toolsets.mjs`),
   so Advanced settings shows them held with their reason.
2. **No way is left to set "Asks first".** The agent-settings route refuses a `mode` (400) and either approval (409,
   held); the Company's apply knows no learning mode; the main Agent's settings tool has no `learning_mode` and refuses
   either approval as held; a change proposal may not name either approval, and a waiting one is refused (migration
   `20270612000001_learning_mode_not_proposable.sql`, after #890's precedent). No row is deleted.
3. **Held files are left untouched.** A note or a Skill already in a profile's `pending/` folder is neither applied nor
   deleted: it stays as the Engine wrote it.
4. **Old Activity log lines still draw.** A line about a learning mode change, or either approval, keeps its words.
5. **The mode returns only if the Engine offers a way to list and approve held writes over its management API.** Then
   gtmworks can show held writes where a person can approve them, and the choice can come back.

## Considered options

- **Keep the mode and show the held files.** Rejected: gtmworks would read the Engine's `pending/` folder on disk, a
  second copy of something the Engine owns, and the Engine has no route to approve them (ADR 0033, ADR 0044).
- **Write both approvals off in every profile on the update.** Rejected: the managed configuration already holds keys
  for every Agent (ADR 0040); writing each profile would be a migration of the Engine's data that a profile changed
  later could undo.
