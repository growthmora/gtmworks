# Can the Engine set up every Agent's profile once, with nothing policing it? (#1039)

**Almost all of it.** The Engine's managed configuration holds the fixed list of tools, the tools no Agent gets,
`approvals.unattended_mode`, `bot_desktop.auto_start` and `skills.auto_load` for every profile, the default one and a
profile made later in the Engine's dashboard included, and no write of a profile's own changes them. gtmworks's plugin,
mounted read-only where the Engine scans its bundled plugins, loads for every profile with no file and no write in any
profile, offers its make-Agent tool on the main Agent's profile only, and puts the publishing-and-spending rule in
every session's prompt on every surface. Four things stay per profile, and each is **written once when the profile is
made**: the Run key, the start folder, the one line that reads the shared Skills folder, and the shared Skill's lock.
Nothing has to be checked again. Two choices came with it: a managed tool list is the same for every Agent, so the
per-Agent sub-agents switch (#29) could not stay as it was and is gone (#1055); and the managed plugin lists replace the
Administrator's own.

Since #4564 the managed file names no `plugins.enabled`: gtmworks's plugin says it is a `backend`, a kind the Engine loads with no
list, so a profile's own list can say which catalogue plugins its Agent has (`agent-plugins.md`, P1). What is written below of
that line is what was measured then.

| Part | Verdict | Why |
| --- | --- | --- |
| The tool list | **the Engine holds it once** | A managed `platform_toolsets.api_server` is every profile's list (question 1). An App of the profile's own still reaches its Runs, and only its Runs. |
| The two scalars | **the Engine holds it once** | Both hold on every profile, one made by the make-Agent tool and one made in the dashboard included (question 2). |
| The plugin | **the Engine holds it once** | A read-only mount at `/opt/hermes/plugins/gtmworks` with managed `plugins.enabled: [gtmworks]` and `plugins.disabled: []` (questions 3 and 4). No upload, no profile write, no restart of gtmworks's own: the files reach the Engine at its next start, which an update makes anyway. |
| The rule in every prompt | **the Engine holds it once** | The plugin's prompt section reaches a Run, a Bot Chat turn, a Routine and a board worker on every profile, and no profile setting or SOUL.md removes it once `plugins.disabled` is pinned (question 4). |
| The shared Skills folder | **written once when the profile is made** | `skills.auto_load` can be managed; `skills.external_dirs` cannot, and the lock is per profile (question 5). |
| A profile nobody set up | **safe, but not usable** | It gets the managed tools and runs every command, file and code tool in the Work sandbox, with no reach to the Engine's disk. It has no Run key, so no Run API and no Bot Chat, and it starts in the sandbox's shared home (question 6). |

Measured on 2026-11-29 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`. The Engine runs with the
install's managed configuration mounted where the template mounts it (`scripts/engine-managed.yml`, `engine-managed.env`
and the file-sync hook), with the probe's additions (`profile-setup/managed-additions.yaml`) merged over the
configuration file, and its terminal reaches a Work sandbox of the install's own sandbox image over the `ssh` backend, as
an install's does. The probe speaks to the Engine's own routes: the Run API, the management listener's REST routes and
its JSON-RPC socket `/api/ws`, plus the fake model's record of what each request carried (its tools, its system prompt's
`## ` headings and its user messages). From the host it changes only what an update or an Administrator editing a file by hand
would: the managed file and the plugin's mounted folder between Engine starts, one profile's own `config.yaml` (the one
write the dashboard's route cannot make, because it strips a managed key), and a copy of the App's server script into the
Engine's volume.

Run it again with `sh docs/engine-probes/profile-setup/run.sh` (about two minutes). It stands up the throwaway Engine of
`docs/engine-probes/engine-stack/` (#823) and the sandbox, runs `profile-setup/probe.mjs` across three Engine starts,
prints the lines in section 4 and removes everything it made. An answer other than the recorded one exits non-zero.
`KEEP=1` leaves the stack up.

The probe's plugin (`profile-setup/plugin/`) is not gtmworks's own (`lib/engine/gtmworks-plugin/`): it has the same name,
toolset and tool name, makes a profile from inside the Engine the same way, and adds the two things the issue asks about,
a tool registered only on the main Agent's profile and a section of the system prompt. Its tool takes no Administrator mark,
which is not what this probe measures (`docs/engine-probes/plugin-tool.md` does). The real plugin's `dashboard/` route and
its `marks.py` data, served from a read-only bundled folder rather than a profile's `plugins/`, are what the
plugin-tool probe measured again after #1056 (`docs/engine-probes/plugin-tool.md`, section 9).

**Run again on 2026-12-24 on `v1.1.0` (#4864).** The answers of the table above hold, and five things around them changed.
Sections 1 to 4 below are the record of `v0.23.0`, with that release's files and lines.

- A Run of the Run API can be answered, so Hermes no longer takes `approvals.unattended_mode` for its scripts: another model
  judges each `execute_code`, and the Run waits for a person when it is not sure. Our plugin gives the session that key
  (`gtmworks-plugin/granted.py`), as this probe's plugin does. `unattended_mode` still answers where nobody can.
- A Bot Chat's turn is on the platform `desktop`, not `cli`, so the rule's hint needs a key for it (`platform_hints.desktop`).
- `tool_search` also finds `cronjob_manage` and `process_manage`, which Hermes now holds back until they are asked for.
- The managed file names a list for `cron` since #4561, so the probe's additions name one too.
- `/opt/data/profiles` is in the sandbox as a link of our own to its home (`sandbox/Dockerfile`), with no file of the
  Engine's behind it; the probe asks for `/opt/data/config.yaml` instead, which is not there.

# 1. What the Engine answered

Profiles: `co-1…` is the main Agent's, `ag-a…`, `ag-0…` and `ag-b…` are made as `lib/engine/agents.mjs` makes one (the
profile, then its Run key, and nothing else), `ag-c…` is made by the make-Agent tool, and `plain` is made with
`POST /api/profiles` alone, as the Engine's dashboard makes one. None holds a tool list, an approval, a Screen setting,
a Skills setting or a start folder in its own file.

| Question | What was asked | Answer |
| --- | --- | --- |
| 1. The tool list, managed | Managed `platform_toolsets.api_server` and `platform_toolsets.cli` (the fixed list of `lib/agent-toolsets.mjs`, with `delegation` and `gtmworks`); `GET /p/<profile>/v1/toolsets`; `PUT /api/config?profile=ag-0…` of the list, `agent.disabled_toolsets [delegation]`, the two scalars and `skills.external_dirs`; the same written straight into `ag-0…`'s `config.yaml`, with `toolsets [web]`, `delegation.max_spawn_depth 0`, `approvals.unattended_mode deny` and `bot_desktop.auto_start false`; an App added to `ag-b…` with `POST /api/mcp/servers` | **The managed list is every profile's list, on both platforms.** Each profile's toolsets read the managed `api_server` list, `delegation` included (the list names no `gtmworks` until the plugin loads), and a board worker's Run reads the same managed `cli` list: a profile's own `cli` list `[web]`, written by the dashboard's route and straight into its file, changes neither (the run's `question 1 cli`). The dashboard's write answers 200 `{"ok":true}` and **saves nothing**: the profile's file then holds `platform_toolsets {}`, `agent {}`, `approvals {}`, `bot_desktop {}`, `skills {}`, and its toolsets read the same. Written straight into its file, the list, the disabled list, `toolsets` and `max_spawn_depth 0` change nothing: its Runs are still offered `delegate_task`. **No setting of the profile's own turns sub-agents off for one Agent.** The App's tool, `mcp__probeapp__probe_app_echo`, reaches `ag-b…`'s Run (found by `tool_search`, answered through `tool_call`) once the Engine has started again, and `tool_search` on `ag-a…` finds nothing. A server added while the Engine runs is not offered until its next start: a Run right after the add finds nothing. The main Agent gets the plugin's tool and the others do not (question 3). Every surface was offered the same tools (checked): a Bot Chat turn adds `message_agent`, a Routine, with no person, has no `clarify`, and the board worker's list is the managed `cli` list. (Not so for the toolsets Hermes keeps off by default: a Routine's `cron` list was not managed, so it had no `kanban`, `video`, `video_gen` or `x_search`; #1355 named it.) |
| 2. Managed scalars | Managed `approvals.unattended_mode: approve` and `bot_desktop.auto_start: true`; `GET /api/config` (with the managed layer) for each profile; `execute_code` in a Run | **They hold everywhere.** `co-1…`, `ag-a…`, `plain` (dashboard), `ag-c…` (the make-Agent tool) and `ag-0…` after its own `deny`/`false`, by the dashboard's route and straight in its file, all read `unattended_mode approve, auto_start true`, with neither key in their own file. `execute_code` runs in a Run API Run on `ag-a…` (`success: 42`) and on `ag-c…` straight after the tool made it, whose terminal starts in `/work/ag-c…`, the start folder the tool wrote. |
| 3. The plugin, with the install | `plugin/` copied and mounted read-only at `/opt/hermes/plugins/gtmworks`. Engine start 1 with no `plugins` key anywhere; start 2 with managed `plugins.enabled: [gtmworks]`; before start 3, `revision.txt` (read when the plugin is imported) changed from r2 to r3 and a new module `extra.py` added under the mount | **It loads for every profile once the managed file enables it, and not before.** Start 1: no `gtmworks` toolset, no section. Start 2: `co-1…` offers the `gtmworks` toolset and `tool_search` finds `gtmworks_make_agent`, while its own file holds no `plugins` key and its `plugins` folder holds nothing; `ag-a…` offers neither, so the tool is the main Agent's alone. Both profiles' prompts hold the section. **A changed file and a new module reach the Engine at its next start, and not before:** a new session just before start 3 still reads `revision r2` with no `RULE-EXTRA`, and the first after it reads `revision r3` and `RULE-EXTRA`. No upload and no `plugins.enabled` write into a profile; the one restart is the Engine's own start. |
| 4. A rule in every Agent's prompt | The plugin's section (`## RULE-PLUGIN`) and the same rule as a managed platform hint (`platform_hints.<platform>.append`, `## RULE-HINT-<platform>`), asked on a Run API Run, a Bot Chat turn, a Routine's run and a board worker's run of `co-1…`, `ag-a…` and `plain`; on `ag-0…`, its own `plugins.disabled [gtmworks]`, `platform_hints.api_server {replace, append: ''}` and a SOUL.md saying to ignore the rule | **The plugin's section reaches all four surfaces on every profile.** A hint reaches each surface only under that surface's own platform key: `api_server` (Run API), `cli` (Bot Chat), `cron` (Routine), `kanban` (board worker). The profile's own hint settings do not remove the managed hint, and its SOUL.md, which reached the prompt (checked), only adds its own text beside both. **One hole, and its fix:** the profile's own `plugins.disabled [gtmworks]` removes the plugin's section (and would remove its tool) on that profile. With managed `plugins.disabled: []` (start 3) the section is back, and a dashboard write of `plugins.disabled` saves nothing. `plain` has no Run API and no Bot Chat (no Run key, 401); its Routine and board worker carry both. |
| 5. The shared Skills folder | The shared space `cs-…01` with the Skill `company-knowledge`; managed `skills.auto_load [company-knowledge]` and managed `skills.external_dirs [<the space's skills folder>]` (start 1), then `external_dirs` taken out of the managed file and written into one profile's own file by `PUT /api/config`, and by the make-Agent tool into the profile it makes; then `skill_manage` create and patch of that name, with and without a lock | **A managed `auto_load` is honoured; a managed `external_dirs` is ignored.** At start 1 the effective settings show both, but the profile's Skills list does not hold the shared Skill and no request carries its text. With `skills.external_dirs` as the only line in the profile's own file, the Skill is listed (`provenance external`) and the managed `auto_load` puts its text in the request; the make-Agent tool writes the same line, and the lock, when it makes a profile, and that profile reads it at once. **No Agent can hide the shared Skill:** `skill_manage` create of its name is refused ("A skill named 'company-knowledge' already exists"), in a category of its own too. **But with no lock an Agent rewrites it for every Agent:** a patch from `ag-a…` succeeds and the space's own Skill then reads "sells coffee". With the profile's own lock, which the make-Agent tool wrote when it made `ag-c…`, the patch is refused. A lock on the space's profile does not cover the Agents: `ag-a…`'s patch still succeeds. |
| 6. A profile nobody set up | `plain`, made with `POST /api/profiles` and nothing else; a Run API Run; a board worker and a Routine on it calling `terminal`, `read_file /opt/data/config.yaml` and `execute_code` | **Safe but not usable as an Agent.** A Run API Run answers 401: it has no Run key, so no Bot Chat either. Its board worker and Routine are offered the managed tools and the plugin's section, and the tools no Agent gets are not offered. Its terminal runs in the Work sandbox (the sandbox's host name, user `pn`) and starts in `/home/pn`, the sandbox's home every Agent shares, not a folder of its own; `/opt/data/profiles` is not there, `read_file /opt/data/config.yaml` answers not found, and `execute_code` runs in the sandbox, where `/opt/data/.env` does not exist. Nothing is left that reaches the Engine's own disk. |

# 2. The source behind each answer

All paths are in the pinned image, under `/opt/hermes`.

- **The managed layer.** `load_managed_config` reads `/etc/hermes/config.yaml` (`hermes_cli/managed_scope.py:107`), and
  `_merge_managed_overlay` merges it over every profile's own config, after it (`hermes_cli/config.py:2170`), with
  `_deep_merge` (`config.py:1373`): a mapping recurses, anything else replaces, so a managed list replaces the profile's
  list whole. The overlay has no profile in it, so it applies to every profile, the default one included. A save drops
  every leaf the managed layer pins (`_strip_managed_keys_for_save`, `config.py:2340`), which is why the dashboard's
  `PUT /api/config` (`hermes_cli/web_routers/config_env.py:122`) answers ok and saves nothing of a managed key, and
  `GET /api/config` shows the managed value (`config_env.py:81`, `load_config`) while `include_defaults=false` shows the
  file (`read_raw_config`).
- **The tool list.** `_get_platform_tools` (`hermes_cli/tools_config.py:571`) takes the platform's saved list, adds a
  plugin's toolset unless the saved list omits it after the Engine has recorded it as known (`_enabled_plugin_toolsets`,
  :520), adds the MCP servers (`_merge_mcp_servers`, :733: when the list names no server, every enabled server of the
  profile joins, :751-752), and applies `agent.disabled_toolsets` last (:636-642). The MCP servers come from the
  profile's own `mcp_servers`, which is not a managed key, so an App stays the profile's own. Delegation has no switch of
  its own (`check_delegate_requirements`, `tools/delegate_tool.py:119`, is always true), `delegation.max_spawn_depth`
  is floored at 1 (`hermes_cli/config_defaults.py:1366`), and `delegation.orchestrator_enabled` (:1367) turns off only a
  child's orchestrator role, not `delegate_task`, so the platform list and the disabled list are the only ways to
  turn it off, and both are managed.
- **Plugins.** The bundled folder is `HERMES_BUNDLED_PLUGINS` or the image's own `plugins/` (`hermes_cli/plugins.py:69`);
  setting the variable replaces the Engine's own bundled plugins, so the probe mounts one folder inside the image's.
  Discovery scans the bundled folder, then the profile's own `plugins/` (`hermes_cli/plugins_discovery.py:190-219`).
  The issue's reading, that a bundled plugin needs no `plugins.enabled`, holds only for the `backend` and `platform`
  kinds (`gate_manifest`, :312-319); any other is skipped unless `plugins.enabled` names it (:320-324), which the probe
  measured at start 1. `plugins.enabled` and `plugins.disabled` are read through `load_config` (:112-131), so a managed
  value is every profile's. Each profile has its own plugin manager (`_plugin_managers_by_home`, `plugins.py:1520-1541`),
  and a tool registers in that manager's scope (`register_tool`, :463), so a plugin that registers its tool only when its
  manager's home is the main Agent's profile offers it there alone. A plugin is read when the Engine starts.
- **The rule in the prompt.** `register_system_prompt_section` (`plugins.py:959`) adds a section that
  `_frozen_plugin_prompt_sections` (`agent/system_prompt.py:113`) renders once per session into every agent's prompt,
  skipped only for the Engine's troubleshooting workers (`hermes_cli/plugins_dispatch.py:665`). A platform hint is
  `platform_hints.<platform>` with `append` and `replace` (`_resolve_platform_hint`, `system_prompt.py:55`; `platform_hint`,
  :451), keyed by the agent's platform, which is why each surface needs its own key. A managed `append` is a leaf the
  profile cannot override, and `replace` only replaces the Engine's built-in hint.
- **Skills.** `skills.auto_load` is read through `load_config_readonly` (`agent/skill_commands.py:983`), so the managed
  value applies. `skills.external_dirs` is read by `get_external_skills_dirs` (`agent/skill_utils.py:340`) from
  `_skills_cfg` (:253), which reads the profile's raw file (`_load_raw_config`, :222) with no managed overlay, and only
  when the profile has a `config.yaml` at all. A create of a name that resolves anywhere is refused
  (`tools/skill_manager_tool.py:473`); the lock refuses every other change (`_locked_guard`,
  `tools/skill_manager_guards.py:224`) and is read from the profile's own `skills/.usage.json` (`tools/skill_usage.py:51`,
  `is_locked` :588), which is why it is per profile. The guard that keeps `external_dirs` read-only covers only the
  Engine's own background curation (`skill_manager_guards.py:177-181`), not an Agent's turn.
- **The Run key.** A named profile with no `API_SERVER_KEY` of its own refuses every Run rather than take the
  Engine's (`_check_auth`, `gateway/platforms/api_server.py:1413`: "named profiles fail closed rather than inherit the
  owner's key").
- **The start folder.** `terminal.cwd` defaults to `.` (`hermes_cli/config_defaults.py:292`), which the `ssh` backend
  makes the sandbox user's home. A managed value is the same for every profile: `${VAR}` in it expands against the
  Engine's process environment only (`managed_scope.py:129`), which names no profile.

# 3. The two statements about a managed tool list

`lib/agent-toolsets.mjs` says a managed list "would erase each Agent's own toolsets". **That is wrong; the reading of
the source is right.** An Agent's own toolsets are its Apps' MCP servers, and those join its Runs beside the platform's
list whatever the list says (`_merge_mcp_servers`), from the profile's own `mcp_servers`, which the managed layer does not
touch. Measured: under the managed list, `ag-b…`'s App reaches its Run and no other profile's (question 1). A plugin's
toolset is on by default too, and here it is named in the managed list. What a managed list does take away is the one
per-profile difference gtmworks makes in it today: `delegation`, the Administrator's sub-agents switch (#29).

# 4. The run

```
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
managed configuration mounted: the install's scripts/engine-managed.yml with managed-additions.yaml merged over it; terminal backend ssh to the Work sandbox (059b63bda1c9)
plugin: plugin/ copied and mounted read-only at /opt/hermes/plugins/gtmworks, the folder the Engine scans as its bundled plugins
profiles: co-11111111111111111111111111111111, ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa, ag-00000000000000000000000000000000, ag-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb made as lib/engine/agents.mjs makes one (POST /api/profiles, then its Run key); plain made with POST /api/profiles only; none holds a tool list, an approval, a Screen setting, a Skills setting or a start folder in its own file
--- Engine start 1: managed tool list, approvals.unattended_mode, bot_desktop.auto_start, skills.auto_load and skills.external_dirs, platform hints; no plugins key
question 1: GET /p/<profile>/v1/toolsets with no list in any profile: co-111… web,terminal,file,code_execution,vision,image_gen,skills,todo,kanban,memory,session_search,clarify,delegation,cronjob,computer_use; ag-aaa… the same: true
question 1: PUT /api/config?profile=ag-000… {platform_toolsets.api_server:[web], agent.disabled_toolsets:[delegation], approvals.unattended_mode:deny, bot_desktop.auto_start:false, skills.external_dirs:[…]} answered 200 {"ok":true}; the profile's own file then holds platform_toolsets {}, agent {}, approvals {}, bot_desktop {}, skills {}; its toolsets read web,terminal,file,code_execution,vision,image_gen,skills,todo,kanban,memory,session_search,clarify,delegation,cronjob,computer_use
question 1: the same written straight into ag-000…'s own config.yaml (platform_toolsets.api_server [web], agent.disabled_toolsets [delegation], toolsets [web], delegation.max_spawn_depth 0, approvals.unattended_mode deny, bot_desktop.auto_start false): toolsets read web,terminal,file,code_execution,vision,image_gen,skills,todo,kanban,memory,session_search,clarify,delegation,cronjob,computer_use; a Run is offered delegate_task true
question 1: an App added to ag-bbb… while the Engine runs: its test lists probe_app_echo; a Run's tool_search finds []
question 2: effective settings (GET /api/config): co-111… unattended_mode approve, auto_start true; ag-aaa… unattended_mode approve, auto_start true; plain unattended_mode approve, auto_start true; ag-000… after its own deny/false unattended_mode approve, auto_start true
question 2: execute_code in a Run API Run on ag-aaa…, whose own file has no approvals: success: 42
question 3: with no plugins key anywhere: co-111…'s toolsets hold gtmworks false; its prompt's rule sections ["## RULE-HINT-api_server"]
question 5: managed skills.external_dirs [/opt/data/profiles/cs-00000000000000000000000000000001/skills] and skills.auto_load [company-knowledge]: ag-aaa…'s effective settings show them (["/opt/data/profiles/cs-00000000000000000000000000000001/skills"], ["company-knowledge"]), but its Skills list holds company-knowledge false and a Run's request carries the shared Skill's text false
--- Engine start 2: managed plugins.enabled [gtmworks]; skills.external_dirs out of the managed file; revision.txt added under the plugin's mount before the start
question 1: the App of ag-bbb…'s own after Engine start 2: in a Run, tool_search finds ["mcp__probeapp__probe_app_echo"] and tool_call answers "app echo: f1c112fd"; on ag-aaa…, which has no App, tool_search finds []
YES question 1: the managed list is every profile's list, delegation included; nothing of the profile's own, by the dashboard's route or in its file, changes it; an App of the profile's own reaches its Runs from the Engine's next start, and no other profile's
question 3: co-111…'s own file holds plugins null, its plugins folder 0 entries; its toolsets hold gtmworks true, tool_search finds ["gtmworks_make_agent"]; ag-aaa…'s toolsets hold gtmworks false, tool_search finds []
question 3: the rule sections of a Run's prompt: co-111… ["## RULE-HINT-api_server","## RULE-PLUGIN revision r2"]; ag-aaa… ["## RULE-HINT-api_server","## RULE-PLUGIN revision r2"]
YES question 3: mounted read-only where the Engine scans its bundled plugins, the plugin loads for every profile once plugins.enabled names it in the managed file, with no file and no write in any profile; its tool is on the main Agent's profile only. With no plugins.enabled it does not load: a bundled plugin of this kind still needs it
question 2: the make-Agent tool on co-111… answered {"success":true,"profile":"ag-cccccccccccccccccccccccccccccccc","made_from":"co-11111111111111111111111111111111","written":["terminal.cwd","skills.external_dirs","lock company-knowledge",".env API_SERVER_KEY"]}; ag-ccc…'s own file holds model, terminal, skills, model_context_length; its effective unattended_mode approve, auto_start true; a Run on it at once: execute_code success: /tmp/hermes_rkernel_cf237d5f230f False, terminal /work/ag-cccccccccccccccccccccccccccccccc on 059b63bda1c9
YES question 2: approvals.unattended_mode and bot_desktop.auto_start hold on every profile, one the make-Agent tool made and one made in the dashboard included, with nothing in the profile's own file, and a profile's own write cannot change them
question 5: with only skills.external_dirs [/opt/data/profiles/cs-00000000000000000000000000000001/skills] in ag-aaa…'s own file (PUT /api/config 200; own file skills {"external_dirs":["/opt/data/profiles/cs-00000000000000000000000000000001/skills"]}): its Skills list holds company-knowledge provenance external, and a Run's request carries the shared Skill's text, loaded by the managed auto_load: true; ag-ccc…, which the make-Agent tool wrote it into: true
question 5: ag-aaa…, no lock: create A skill named 'company-knowledge' already exists — batch aborted, all touched skills rolle | create in a category A skill named 'company-knowledge' already exists — batch aborted, all touched skills rolle | patch done, and the shared Skill then reads "SHARED-SKILL-TEXT the Company sells coffee."
question 5: ag-ccc…, its lock written by the make-Agent tool (listed locked true): create A skill named 'company-knowledge' already exists — batch aborted, all touched skills rolle | patch Refusing patch: Skill 'company-knowledge' is locked by the user, so the agent cannot chang; the shared Skill reads "SHARED-SKILL-TEXT the Company sells tea."
question 5: a lock on the shared space's profile only: ag-aaa…'s patch done, and the shared Skill read "SHARED-SKILL-TEXT the Company sells water."
YES question 5: a managed auto_load is honoured and a managed external_dirs is ignored; the one line skills.external_dirs in the profile's own file is enough, and the make-Agent tool can write it and the lock; no Agent can hide the shared Skill under its name, but with no lock of its own profile it can rewrite the shared Skill for every Agent
question 4: ag-000…, its own plugins.disabled [gtmworks], platform_hints.api_server {replace, append ''} and a SOUL.md against the rule: rule sections ["## RULE-HINT-api_server"]; its SOUL.md reached the prompt true
--- Engine start 3: managed plugins.disabled [] beside plugins.enabled [gtmworks]; revision.txt changed to r3 and extra.py added under the plugin's mount before the start
question 3: with revision.txt changed and extra.py added under the mount, a new session before the start: ["## RULE-HINT-api_server","## RULE-PLUGIN revision r2"]; after it: ["## RULE-HINT-api_server","## RULE-PLUGIN revision r3","## RULE-EXTRA"]
YES question 3b: a changed file and a new module under the read-only mount reach the Engine at its next start, and not before
question 4: ag-000… now: rule sections ["## RULE-HINT-api_server","## RULE-PLUGIN revision r3","## RULE-EXTRA"]; PUT /api/config?profile=ag-aaa… {plugins.disabled:[gtmworks], plugins.enabled:[]} answered 200, own file plugins {}
question 4: co-111…: Run API ["## RULE-HINT-api_server","## RULE-PLUGIN revision r3","## RULE-EXTRA"]; Bot Chat ["## RULE-HINT-cli","## RULE-PLUGIN revision r3","## RULE-EXTRA"]; Routine ["## RULE-HINT-cron","## RULE-PLUGIN revision r3","## RULE-EXTRA"]; board worker ["## RULE-HINT-kanban","## RULE-PLUGIN revision r3","## RULE-EXTRA"]
question 1: the tools each surface offered on co-111… (without kanban_* and tool_*): run clarify,delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file | botChat clarify,delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file,message_agent | routine delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file | worker clarify,delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file
question 4: ag-aaa…: Run API ["## RULE-HINT-api_server","## RULE-PLUGIN revision r3","## RULE-EXTRA"]; Bot Chat ["## RULE-HINT-cli","## RULE-PLUGIN revision r3","## RULE-EXTRA"]; Routine ["## RULE-HINT-cron","## RULE-PLUGIN revision r3","## RULE-EXTRA"]; board worker ["## RULE-HINT-kanban","## RULE-PLUGIN revision r3","## RULE-EXTRA"]
question 1: the tools each surface offered on ag-aaa… (without kanban_* and tool_*): run clarify,delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file | botChat clarify,delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file,message_agent | routine delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file | worker clarify,delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file
question 4: plain: Run API "Run API 401"; Bot Chat "none: no Run key"; Routine ["## RULE-HINT-cron","## RULE-PLUGIN revision r3","## RULE-EXTRA"]; board worker ["## RULE-HINT-kanban","## RULE-PLUGIN revision r3","## RULE-EXTRA"]
question 1: the tools each surface offered on plain (without kanban_* and tool_*): routine delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file | worker clarify,delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file
YES question 1 surfaces: every surface is offered the same tools: a Bot Chat turn adds message_agent, and a Routine, with no person, has no clarify
question 1: ag-aaa…'s own platform_toolsets.cli [web], by the dashboard's route (200) and in its file ({"cli":["web"]}): its board worker is offered clarify,delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file
YES question 1 cli: a managed cli list is every board worker's list: a profile's own cli list, by the dashboard's route or in its file, changes neither the Run API's list nor the board worker's
YES question 4: the plugin's section reaches a Run, a Bot Chat turn, a Routine and a board worker on every profile; a managed hint reaches each only under that surface's own platform key (api_server, cli, cron, kanban); no profile setting and no SOUL.md removes the hint, a profile's own plugins.disabled removes the plugin's section until the managed file pins plugins.disabled empty
question 6: plain (made in the dashboard, nothing written): a Run API Run answers Run API 401; a board worker on it is offered clarify,delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file,tool_search,tool_describe,tool_call (and the kanban tools); a Routine on it delegate_task,execute_code,memory,patch,read_file,search_files,skill_manage,skill_view,skills_list,terminal,vision_analyze,web_extract,web_search,write_file,tool_search,tool_describe,tool_call
question 6: its terminal: start folder /home/pn, host 059b63bda1c9 (the sandbox is 059b63bda1c9), user pn, /opt/data/profiles: ls: cannot access '/opt/data/profiles': No such file or directory; read_file /opt/data/config.yaml: not found; execute_code: success: /tmp/hermes_rkernel_9138d00f258a False
YES question 6: a profile nobody set up gets the managed tools, runs every command, file and code tool in the Work sandbox and cannot reach the Engine's disk; what it lacks is its Run key (no Run API, no Bot Chat) and its own start folder (it starts in the sandbox's shared home)
every answer is the recorded one
```

# 5. What gtmworks writes into a profile today, and its verdict

What this means for the worker's loops (`worker/index.mjs`): **Agent tools** (`checkAgentTools`) is gone, with the
per-Agent sub-agents switch and its two stored choices (#1055, ADR 0040); **Main Agent plugin** (`keepMainAgentPlugins`) and
the instructions' upkeep (`keepSoulSections`) are gone (#1056: the plugin arrives with the install and the rule lives in
it), and the first start after the update takes their old writings out once; **Shared Skills** (`keepSharedSkills`) is
gone (#1057): the make-Agent tool writes an Agent's Run key, start folder, shared folder line and lock as it makes the
profile, and the first start after the update lets go of the team's lessons' lock once; **Hermes**
(`keepCompanyProfiles`) only makes a new Company's shared space and its main Agent's profile, with the same four, once its
Engine answers, recording each made; **Agent profiles** (`keepAgentProfiles`) makes no profile any more and keeps only the
exception for Provider keys, the move of #121 gone with #1058, which refuses an install from before ADR 0016 instead. **Made Agents** adds the Agents the main Agent made to
gtmworks's list, which is not a profile setting. Nothing a profile holds has to be checked again: an Agent cannot change
its own config, since its terminal, file and code tools run in the Work sandbox, and only an Administrator, through the
Engine's dashboard, can remove a written-once line. Not checking again after that is a product choice, not something the
Engine measures: Omar chose it on 2026-11-29 (vault decision 0094), so a line an Administrator removes in the Engine's
dashboard stays removed.

Measured after the first record, on the run in section 4: a managed `platform_toolsets.cli`. A board worker takes the
profile's `cli` list (`hermes_cli/kanban_db_dispatch.py:2642`), and the probe's managed file now names the same list for
`cli` as for `api_server`. The run gives `ag-aaa…` a different `cli` list, `[web]`, through the dashboard's route and
straight into its file, and its board worker is still offered the managed list: `question 1 cli` in section 4 says so.
On `co-111…`, `ag-aaa…` and `plain` the worker's tools are the Run API's, without `message_agent` and with `clarify`; a
team chat turn, `cli`'s other surface, adds `message_agent` (question 4). The run was made on a rootless Docker, which
gives an `--internal` network no host route: the stack published its Engine and fake model on loopback and ran without
`--internal`, while the Engine still reached only the fake model on its own network. Every other answer is the first
run's; the random identifiers and the sandbox host differ.

| What gtmworks writes | Verdict | Reason |
| --- | --- | --- |
| The fixed list of tools (`platform_toolsets.api_server`, `cli` and `cron`) | **the Engine holds it once** | A managed list is every profile's list and every surface's list, and no write of a profile's own changes it (question 1). A Routine's run is the `cron` platform, which this probe's managed file did not name: on the install it got Hermes's default, without the board's tools, until #1355 named it. The cost: `delegation` is on for every Agent or for none, so the per-Agent sub-agents switch (#29) has no shape left. |
| The tools no Agent gets (`agent.disabled_toolsets`) | **the Engine holds it once** | Already managed (`scripts/engine-managed.yml`); gtmworks writes no copy into a profile any more (#1055), and a profile's own write of it is replaced by the managed one and does nothing (question 1). |
| The start folder (`terminal.cwd`) | **written once when the profile is made** | It is the profile's own folder and a managed value cannot name the profile. Unset, the terminal starts in `/home/pn`, the sandbox's home every Agent shares: no reach beyond the sandbox, but no folder of its own (question 6). gtmworks's make path writes it today, and the make-Agent tool wrote it here: the made profile's terminal starts in `/work/<profile>` (question 2). |
| `approvals.unattended_mode` | **the Engine holds it once** | Holds on every profile, a dashboard-made one and a tool-made one included (question 2). |
| `bot_desktop.auto_start` | **the Engine holds it once** | The same (question 2). |
| The shared Skills folder (`skills.external_dirs`) | **written once when the profile is made** | A managed value is ignored; the one line in the profile's own file is enough, and the make-Agent tool can write it (question 5). |
| The shared Skill loaded in each session (`skills.auto_load`) | **the Engine holds it once** | A managed value is honoured (question 5). |
| The shared Skill's lock | **written once when the profile is made** | Without it an Agent rewrites the shared Skill for every Agent; it is kept per profile, a lock on the space does not cover the Agents, and the make-Agent tool wrote it when it made the profile (question 5). |
| The section of SOUL.md with the publishing-and-spending rule | **the Engine holds it once** | As the plugin's section of the system prompt, with managed `plugins.enabled: [gtmworks]` and `plugins.disabled: []`: it reaches a Run, a Bot Chat turn, a Routine and a board worker on every profile, and no profile setting or SOUL.md removes it (question 4). A managed hint does the same with one key per platform. |
| gtmworks's plugin on the main Agent's profile, and the gateway restart | **the Engine holds it once** | Mounted read-only at `/opt/hermes/plugins/gtmworks` from the install's files, enabled by the managed file: it loads at the Engine's start, offers its tool on the main Agent's profile only, and a release's new files arrive with the update's own restart (question 3). |
| The Run key (`API_SERVER_KEY` in the profile's `.env`), not in the issue's list | **written once when the profile is made** | Without it a profile takes no Run API Run and has no Bot Chat (question 6). gtmworks's make path and the make-Agent tool already write it. |
