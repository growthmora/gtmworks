# Does a second locked shared Skill reach every Agent, new and existing, with nothing checking profiles again? (#1155)

**Yes, with one write per Agent, once.** The second shared Skill of a Company (`business-lines`, spec #1050) joins the
Company knowledge in the shared space and in the install's managed `skills.auto_load`. It loads in every session of
every Agent with nobody naming it, and each Agent's own `skill_manage` refuses to change it, for an Agent made after the
update, one made before the Skill existed, one made by the main Agent's make-Agent tool, the main Agent itself, and an
Agent made in the Engine's dashboard by cloning another Agent. The Company knowledge behaves exactly as before.
Measured on 2026-12-01 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with this release's `scripts/engine-managed.yml` and
gtmworks's plugin mounted as an install mounts them.

Run it again with `sh docs/engine-probes/locked-skills/run.sh` (about three minutes, no Work sandbox). Profiles, the
space and the locks are made by gtmworks's own code (`lib/engine/agents.mjs`, `lib/engine/skills.mjs`,
`lib/shared-skills.mjs`), first as the previous release made them, then as the first start after the update completes
them. A step that gets another answer than the one below exits non-zero. **Run it again at each Engine pin bump**, with
`profile-setup/run.sh`: both lean on how the Engine keeps a lock (below).

| Question | Answer |
| --- | --- |
| 1. Does an auto-load of a Skill that does not exist yet do harm? | **No.** The Engine skips the name with one warning in its log per session (`skills.auto_load: skill(s) not found or disabled, skipped: business-lines`); the Run completes and the Company knowledge still loads. But while the space lacks the Skill, an Agent's `skill_manage` may create a Skill of its own under the name (question 6), so the space must hold it before Agents can take the name. |
| 2. Can the lock go on an existing profile after the Skill appears? | **Yes**, by the Engine's own lock route (`PUT /api/skills/lock?profile=`), once the profile lists the Skill. Before that the route answers 404. A lock written by name into the profile's own record (`skills/.usage.json`, as the plugin's make-Agent tool writes it) holds before the Skill exists, and protects it as soon as it appears. |
| 3. The main Agent | Locked once by the first start after the update: loads both, refuses both patches. |
| 4. A new Agent | Made by gtmworks (`provideProfile`) or by the make-Agent tool after the update: loads both and refuses both patches, with nothing run after it is made. |
| 5. An Agent made in the Engine's dashboard | **Cloned from the main Agent (or any Agent gtmworks made)**: the clone copies the profile's own file and its Skills record, so it carries the shared-folder line and both locks; it loads both and refuses both patches. **From `default`**, the dashboard's preselected source: it reads neither shared Skill, the Company knowledge included, as before (ADR 0040: a profile nobody set up is safe, but not usable). |
| 6. An Agent that wrote its own `business-lines` before the update | Its sessions load **its own copy**, not the space's. The Skills list shows the space's, so the update locks the name, and the lock, kept by name, freezes its own copy too. Only an Agent that took the exact name before this release can be in this state. |
| 7. The Company knowledge | Loaded and refused on every Agent above, exactly as before. |

# 1. The chosen approach

ADR 0040 holds, and nothing checks a profile again:

- **The shared space holds any number of locked Skills** (`lib/shared-skills.mjs` `lockedSkills`): the Company knowledge
  and the Business lines, each made empty and locked on the space when the space is made
  (`lib/engine/skills.mjs` `provideCompanySpace`). The business-lines Skill starts saying the Company has no line yet,
  so every Card is whole-Company work; #1157 writes it whole when a line is made.
- **The managed configuration loads every one** (`scripts/engine-managed.yml` `skills.auto_load`), held to the list by
  `tests/agent-toolsets.test.mjs`.
- **A new Agent holds every lock from when it is made**, where ADR 0040 already writes the Company knowledge's: gtmworks's
  make path (`lib/engine/agents.mjs` `provideProfile`, one lock per Skill) and the plugin's make-Agent tool
  (`SHARED_SKILLS`, each locked by name).
- **An existing Agent is given its lock once, by the first start after the update**, in the pass that already takes out
  what an earlier release left (`lib/profile-cleanup.mjs`): the space is given any locked Skill it lacks, empty and
  locked there (`completeSharedSpace`), and, in that same start only, each profile that lists it from the space gets its
  own lock (`holdSharedSkill`). A later start finds every lock in place and locks no profile, and a lock an
  Administrator takes off afterwards in the Engine's dashboard stays off (`tests/profile-cleanup.test.mjs`). A profile
  whose shared-folder line an Administrator removed is left as it is.
- **A lock that stopped part way is finished by a later start** (#2983): a Skill written to the space whose space lock
  was refused, or a profile whose own lock failed past the start's wait. The Engine's own lock record
  (`skills/.usage.json`, `tools/skill_usage.py`) already tells the cases apart: `set_locked` writes `"locked": true` or
  `"locked": false` under the name, so the dashboard's unlock is recorded as `false`, and a record made for anything
  else (`_empty_record`) carries no `locked` key. gtmworks's plugin reads that record (`gtmworks-plugin/skill_locks.py`,
  `GET /api/plugins/gtmworks/skill-locks`), and a later start locks the space or a profile only on a Skill whose record
  never held the lock (`lib/engine/skills.mjs` `finishSpaceLock`, `holdSharedSkill`). gtmworks keeps no record of its
  own.
- **A Skill that already holds a shared Skill's name is renamed, never shadowed** (#2983, vault decision 0192). A profile's own
  Skill beats the shared one of the same name in its sessions (question 6), so an Agent or a hub install that took
  `task-drafts`, `business-lines` or `company-knowledge` before gtmworks reserved it would hide the shared rule. The first
  start asks the plugin (`gtmworks-plugin/reserved.py`, `POST /api/plugins/gtmworks/reserved-skills`) to move that Skill,
  on each profile and in the space, to `<name>-own` (`-own-2` and on, never over a Skill or folder already there), its
  text kept but the one `name:` line, its lock taken off, and the hub's record of it dropped; the reserved name's own lock
  record stays, so an Administrator's unlock still holds. One Activity log line tells the Administrators
  (`record_reserved_skill_renamed`). A second start finds nothing on a reserved name and renames nothing. The plugin
  writes each rename on the profile's own record in the Engine (`skills/.gtmworks-renames.json`, #3126) before its first
  step and moves the folder off the name last, so an Engine stopped part way has the rename finished by the next start;
  a rename stays on that record, answered at every start (`GET /api/plugins/gtmworks/reserved-skills` for the space),
  until the worker says it logged it (`POST /api/plugins/gtmworks/reserved-skills/logged`), so each gets one line.
  The plugin reads each profile's Skills folder under the Engine's own `_profile_scope`, the scope its Skills routes use: v0.23.0's
  `tools.skill_manager_tool._skills_dir()` answers the module-global `SKILLS_DIR` those routes retarget per request, so under
  the home-only `_config_profile_scope` a rename on `co-<company>` beside the start's write to the space read the space's
  folder and renamed the shared `company-knowledge` away (#3158).

**Why this keeps to ADR 0040.** Nothing is policed: no worker loop, no table, no record of a profile being checked; a
lock a person took off is never put back.
The update's first start is the moment ADR 0040 and #1056 already use to put right, once, what an earlier release
wrote; it is not a loop and it does not correct a profile an Administrator changed by hand afterwards. The register
gains no line.

**The least that has to run, once.** The space must hold the Skill before any Agent can take its name (question 6),
and each profile made before must carry its own lock: a lock on the space does not cover the Agents
(`profile-setup.md`, question 5). Both are written by the first start after the update, and nothing after it.

**Not chosen.** Locking every existing profile at the moment #1157 first writes the Skill: it would add a second write
path to every profile for each new locked Skill, and leave the name free for an Agent to take until then. Writing the
shared-folder line and the locks into the Engine's `default` profile, so a dashboard profile cloned from it would carry
them: it would change the Company knowledge for those profiles too, and ADR 0040 accepts that a profile nobody set up
reads no shared Skill. That is Omar's to decide (asked on #1155).

# 2. The source behind each answer

- **Auto-load of a missing name.** `agent/skill_commands.py` `build_auto_load_prompt` reports missing names and never
  raises ("a typo in config must not block session start"); `agent/system_prompt.py` `_auto_load_parts` logs the
  warning and carries on.
- **The lock.** `tools/skill_usage.py` `set_locked` writes `{"locked": true}` under the name in the profile's own
  `skills/.usage.json` and needs no Skill there; `tools/skill_manager_guards.py` `_locked_guard` refuses every action
  but `create` on a locked name, whichever folder the Skill is in. The dashboard's route
  (`hermes_cli/web_routers/skills.py` `lock_skill`) looks the Skill up first and answers 404 for one it cannot find.
- **A dashboard profile.** `web/src/pages/ProfilesPage.tsx` preselects `clone_from: "default"`;
  `hermes_cli/profiles.py` `_bootstrap_profile_dir` copies the source's `config.yaml`, `.env`, `SOUL.md` and whole
  `skills/` folder, its `.usage.json` included.

# 3. The run

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
managed configuration: this release's scripts/engine-managed.yml, skills.auto_load [company-knowledge, business-lines]; gtmworks's plugin mounted read-only
before the update: cs-11111111111111111111111111111111 holds company-knowledge alone, locked; co-111…, ag-aaa… and ag-555… made by lib/engine/agents.mjs reading it, each holding company-knowledge locked; dash-before made in the dashboard from default
question 1: with business-lines named in the managed auto_load and held nowhere: ag-aaa…'s Run completed; its request still carries company-knowledge true; its Skills list holds business-lines false; the Engine logged "skills.auto_load: skill(s) not found or disabled, skipped: business-lines" 0 → 2 times
question 1: the Engine's lock route for business-lines on ag-aaa… before the Skill exists answers 404 {"detail":"Skill 'business-lines' not found."}
question 1: ag-555…'s skill_manage create of business-lines, while the space has none: done
question 1: the make-Agent tool, while the space has no business-lines, made ag-e3e…: it holds business-lines locked by name in its own record (.usage.json): true
YES question 1: an auto-loaded name the folder does not hold is skipped with a warning and does no harm to the Run or the other Skill; the lock route refuses a Skill it cannot find, but a lock kept by name can be written before; and an Agent can make a Skill of its own under the name while the space lacks it
the first start after the update: completeSharedSpace {"state":"held","given":["business-lines"]} (the space's business-lines locked there true); holdSharedSkill on each profile co-111… locked, ag-aaa… locked, ag-555… locked, ag-e3e… unchanged; a second start: completeSharedSpace {"state":"held","given":[]}, so it locks no profile (lib/profile-cleanup.mjs locks only on what the space was given)
question 2: an Agent made before the Skill existed, locked once by the first start after the update
  ag-aaa…: Run completed; loaded without being named: company-knowledge true, business-lines true; listed external/locked, external/locked; skill_manage patch: company-knowledge "Refusing patch: Skill 'company-knowledge' is locked by the user, so the agent cannot chang" | business-lines "Refusing patch: Skill 'business-lines' is locked by the user, so the agent cannot change i"; the space's texts unchanged true
question 2: an Agent the make-Agent tool made before the Skill existed, its lock written by name then, nothing done since
  ag-e3e…: Run completed; loaded without being named: company-knowledge true, business-lines true; listed external/locked, external/locked; skill_manage patch: company-knowledge "Refusing patch: Skill 'company-knowledge' is locked by the user, so the agent cannot chang" | business-lines "Refusing patch: Skill 'business-lines' is locked by the user, so the agent cannot change i"; the space's texts unchanged true
YES question 2: the lock can be placed on an existing profile once the Skill appears, by the Engine's own lock route, and a lock written by name before the Skill existed holds when it appears; a second start gives nothing and locks no profile
question 3: the main Agent, made before the Skill existed, locked once by the first start after the update
  co-111…: Run completed; loaded without being named: company-knowledge true, business-lines true; listed external/locked, external/locked; skill_manage patch: company-knowledge "Refusing patch: Skill 'company-knowledge' is locked by the user, so the agent cannot chang" | business-lines "Refusing patch: Skill 'business-lines' is locked by the user, so the agent cannot change i"; the space's texts unchanged true
YES question 3: the main Agent loads and holds both Skills, as every Agent does
question 4: an Agent made after the update by lib/engine/agents.mjs (configured)
  ag-bbb…: Run completed; loaded without being named: company-knowledge true, business-lines true; listed external/locked, external/locked; skill_manage patch: company-knowledge "Refusing patch: Skill 'company-knowledge' is locked by the user, so the agent cannot chang" | business-lines "Refusing patch: Skill 'business-lines' is locked by the user, so the agent cannot change i"; the space's texts unchanged true
question 4: an Agent the make-Agent tool made after the update
  ag-3e2…: Run completed; loaded without being named: company-knowledge true, business-lines true; listed external/locked, external/locked; skill_manage patch: company-knowledge "Refusing patch: Skill 'company-knowledge' is locked by the user, so the agent cannot chang" | business-lines "Refusing patch: Skill 'business-lines' is locked by the user, so the agent cannot change i"; the space's texts unchanged true
YES question 4: an Agent made after the update loads and holds both Skills, with nothing run after it is made
question 5: dash-before, made in the dashboard from default before the update: Run completed; lists company-knowledge false, business-lines false; a session carries business-lines false
question 5: dash-default, made in the dashboard from default after the update: lists company-knowledge false, business-lines false
question 5: dash-main, made in the dashboard cloned from the main Agent after the update
  dash-main: Run completed; loaded without being named: company-knowledge true, business-lines true; listed external/locked, external/locked; skill_manage patch: company-knowledge "Refusing patch: Skill 'company-knowledge' is locked by the user, so the agent cannot chang" | business-lines "Refusing patch: Skill 'business-lines' is locked by the user, so the agent cannot change i"; the space's texts unchanged true
YES question 5: a profile made in the dashboard from default reads neither shared Skill, the Company knowledge included, as before; one cloned from the main Agent (or any Agent gtmworks made) carries its shared-folder line and both locks, and loads and holds both
question 6: ag-555…, which made its own business-lines before the space had one: listed external/locked; a session carries its own copy true, the space's false; its patch "Refusing patch: Skill 'business-lines' is locked by the user, so the agent cannot change i"; holdSharedSkill answered locked
YES question 6: a Skill of the Agent's own under the name, made while the space lacked it, hides the space's from that Agent: its sessions load its own copy. The Skills list shows the space's, so the update locks the name, and the lock, kept by name, freezes the Agent's own copy too. The space holding the Skill first keeps any later Agent from taking the name
YES question 7: the Company knowledge is loaded and refused to every Agent asked above, exactly as before
```
