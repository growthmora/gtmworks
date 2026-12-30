# Can a tool an Engine plugin registers know which person it works for? (#828, #829; the plugin's new place, #1056; a Card's line, #1156; a removed line's Skill, #1160)

Yes. Measured on 2026-11-26 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the Engine's network closed to all but the fake model.

gtmworks's plugin (`lib/engine/gtmworks-plugin/`) arrives with the install, mounted read-only where the Engine scans its
bundled plugins, and the managed configuration enables it for every profile (scripts/engine-template.yml,
scripts/engine-managed.yml; probe #1039, `docs/engine-probes/profile-setup.md`, questions 3 and 4). The Engine loads it for
every profile at its start: no file and no write lands in a profile, nothing restarts a gateway, and what a release changes
in the plugin arrives with the update's own start of the Engine. The plugin registers three things: the publishing-and-spending and doing-the-work rules as a section of every session's system prompt, the main Agent's team tools (`gtmworks_make_agent`, and `gtmworks_change_agent_setting` since #1134) on the main Agent's profile only (`co-<company id>`), and its own route on the management listener. gtmworks tells the plugin, through that route, that one session is an Owner's; the tools read that mark from the plugin's data in the Engine's own volume, so they decide with no call out of the Engine. In that session a tool acts; in any other it refuses with a reason the Agent can say. Each act a team tool carried out is kept there too, and gtmworks reads it through the same route and writes the Activity log entry with the Administrator's name. The same route changes a Card's Business line, the Engine's `tenant`, which no route of the Engine's own can change after a Card is made, and leaves one comment in a fixed form that counts the change (#1156, section 11). It also deletes a removed line's own Skill from the Company's shared space, which no route of the Engine's own deletes (#1160, section 12).

Run it again with `sh docs/engine-probes/plugin-tool/run.sh` (about five minutes): it stands up the throwaway Engine of
`docs/engine-probes/engine-stack/` (#823), mounts `lib/engine/gtmworks-plugin/` read-only at
`/opt/hermes/plugins/gtmworks` and a managed configuration that enables it, runs `plugin-tool/probe.mjs`, prints the lines
below and removes everything it made. A step that gets another answer than the one below exits non-zero with the Engine's
answer. The install's own backup and restore with the plugin in place run apart, on a real install:
`bash docs/engine-probes/plugin-tool/install-backup.sh` (section 8).

# 1. What the Engine answered

| Step | Answer |
| --- | --- |
| The Engine's network | `internal: true`, holding the Engine and the fake model only. A stand-in install on a network of its own, reached from inside the Engine: `OSError` (no route). Every row below ran this way. |
| The plugin mounted at `/opt/hermes/plugins/gtmworks`, `plugins.enabled: [gtmworks]` and `plugins.disabled: []` in the managed file, no restart | The Engine's start loads it for every profile. The main Agent's profile (`co-…`) is offered toolset `gtmworks` with the tool. Another Agent's (`ag-…`) was offered neither when this was first measured; it now has the toolset, for its App and Skill boxes (#4561, #4563), and `gtmworks_make_agent` refuses it (asked on v1.1.0, #4864). No profile holds a file of the plugin or a `plugins` line of its own. |
| The publishing-and-spending rule in a Run's prompt on `co-…` and `ag-…` | Both sessions' system prompts hold `## Publishing and spending`, on every profile. |
| The rule after `ag-…`'s own `plugins.disabled [gtmworks]` is written through the dashboard's route and its instructions are replaced | The managed `plugins.disabled: []` wins and the rule stays; the write saves nothing. |
| The plugin's route with no key / a wrong key | 401 `unauthenticated` / 401 `invalid_or_expired` |
| The line route (`POST /api/plugins/gtmworks/card-lines?profile=default`) with no key / a wrong key | 401 `unauthenticated` / 401 `invalid_or_expired`; the next row's first change finds the Card at none with no comment |
| The line route for a Card the board does not hold (`t_00000000`) | 404 `{"detail": "Card t_00000000 not found"}` |
| The line route with a line that is no slug (`RS Learning`) | 422 |
| A Card's line set to `rs-learning`, then `rs-learning` again, then to none (`null`) | `changed: true`, tenant `rs-learning`, one comment `Line changed: none -> rs-learning, by Omar Abdo`; then `changed: false` and no new comment; then `changed: true`, tenant `null`, a second comment `Line changed: rs-learning -> none, by Mona Said`. Both comments under the author `gtmworks`. The Card's events: `created, edited, commented, edited, commented` |
| Counting the changes with one search of the board's comments (`/opt/data/kanban.db`) | `SELECT count(*) FROM task_comments WHERE author = 'gtmworks' AND body LIKE 'Line changed: %'` answers 2 |
| Mark `conversation-owner` (`POST /api/plugins/gtmworks/owner-sessions?profile=co-…`) | 200 `{ok: true}` |
| A Run naming the tool directly | not offered: `Tool 'gtmworks_make_agent' does not exist. Available tools: … tool_call, tool_describe, tool_search …` |
| A Run in the Owner's session calling it through `tool_call` | events `tool.started gtmworks_make_agent`, `tool.completed gtmworks_make_agent error=false`; answer `{success: true, profile: "ag-…", name, speciality}` |
| The same in another session | events `tool.started gtmworks_make_agent`, `tool.completed gtmworks_make_agent error=true`; answer `{success: false, error: "Only an Administrator of this Company can make an Agent. Ask an Administrator to make it."}` |
| A Run on the profile the tool made right after | `completed`, "the new Agent answers"; no restart |
| A board worker's Run on `co-…` | its prompt holds `## Publishing and spending`; the board worker is offered no plugin tool |
| After an Engine restart | the marks still listed; the tool succeeds in the Owner's session |
| After the Engine's container is removed and a new one started on the same volume with the same mounts (what an update does) | the tool succeeds; the plugin is the mounted one and its `plugin-data/gtmworks/data.db` is where it was |
| Take the mark off, call again (5 times) | refused on the first call every time, no call in between succeeded |
| `tools.tool_search.enabled: off` on the profile, the tool named directly | events name it, `{success: true}` |

# 2. What the handler is told

The dispatcher passes keyword fields a handler may declare (`tools/registry.py` `dispatch`, `model_tools.py`
`dispatch_kwargs`): `task_id`, `session_id` and `user_task`. That is the whole documented contract. The rest the product's
handler reads from the Engine's own scope: the profile it registers for (`hermes_constants.get_hermes_home()`) and, for a
board worker, the Card in the worker's environment.

| Field | A Run API Run | A board worker's Run |
| --- | --- | --- |
| `session_id` | the session gtmworks chose, `conversation-owner` | `local-<64 hex>`, made by the worker, not known before it starts |
| the profile (`hermes_constants.get_hermes_home()`) | `/opt/data/profiles/co-…` | `/opt/data/profiles/co-…` |
| the platform (`gateway.session_context.get_session_env`) | `HERMES_SESSION_PLATFORM: api_server`, `HERMES_SESSION_KEY: agent:co-…:api_server:dm:<session>` | `HERMES_SESSION_SOURCE: kanban` |
| the Card | — | `HERMES_KANBAN_TASK: t_…`, `HERMES_KANBAN_BOARD: default` |

The product's tool decides by the session for a Conversation: gtmworks marks a Conversation with the main Agent when its
sender is an active Owner (`lib/conversation-start.mjs`), and takes the marks off when they stop being one
(`lib/owner-marks.mjs`). A board worker's session is not marked, so the tool refuses there; the board's own tools are what
a Card's worker uses.

# 3. What offers the tool to each Run

- **The plugin is bundled, not per profile.** It is mounted at `/opt/hermes/plugins/gtmworks`, the folder the Engine scans
  for its bundled plugins (`hermes_cli/plugins.py`, `get_bundled_plugins_dir`), and the managed `plugins.enabled: [gtmworks]`
  names it for every profile (a bundled plugin of its kind is still opt-in; #1039, question 3; since #4564 its kind is `backend`, which
  loads with no list, and the managed file names none, `agent-plugins.md` P1). `plugins.disabled: []` is
  managed too, so a profile's own list cannot remove it (question 4).
- **It registers the tool on the main Agent's profile only.** The dashboard and the gateway create one plugin manager per
  profile home (`_plugin_managers_by_home`, `hermes_cli/plugins.py`), and `register(ctx)` reads the home it is called for:
  `co-<32 hex>` gets `gtmworks_make_agent`, any other profile gets the rule section alone.
- **Both Runs take a plugin's toolset by default.** A Run API Run takes the profile's `platform_toolsets.api_server`; a board
  worker takes `platform_toolsets.cli`, resolved at dispatch (`hermes_cli/kanban_db_dispatch.py`,
  `_resolve_worker_cli_toolsets`). A plugin toolset is on in both unless the saved list omits it after the Engine has
  recorded it as known (`hermes_cli/tools_config.py`, `_enabled_plugin_toolsets`).
- **It is deferred.** Every plugin tool is eligible for the Engine's tool search (`tools/tool_search.py`,
  `is_deferrable_tool_name`), so with `tools.tool_search.enabled: auto` (the default) a Run's own list holds `tool_search`,
  `tool_describe` and `tool_call`, and the model reaches the tool through `tool_call`. The events still name the tool itself.
  `tools.tool_search.enabled: off` on the profile puts it in the Run's own list, and every other deferred tool with it.
- **It loads at an Engine start.** The gateway reads plugins when it starts; a changed file under the mount reaches it at
  the next start, and not before.

# 4. Where it lives and what carries it

- The plugin: `/opt/hermes/plugins/gtmworks/`, from the install's own files, mounted read-only. What it was told:
  `/opt/data/profiles/<profile>/plugin-data/gtmworks/data.db` (`plugins/plugin_storage.py`; the install folder is replaced
  by a release, so state never goes there). The data is in the Engine's data volume.
- **An Engine restart** keeps the marks (table, row "After an Engine restart").
- **`gtmworks update`** pulls the new Engine image and recreates the Engine's container on the same data volume
  (`scripts/install.sh`): the new release's plugin is on disk in the install folder and mounted at the new container's start,
  the marks stay in the volume, and gtmworks restarts no gateway for it.
- **A backup and a restore** carry the marks only: the plugin comes from the install's own files, not the archive. The
  install's own commands, on the install proof's own stack, run in `docs/engine-probes/plugin-tool/install-backup.sh`
  (section 8): a source install, a session marked, `sh scripts/install.sh backup`, the install removed, a fresh install whose
  Engine held no profile at all, and `sh scripts/install.sh restore <archive>`. The archive holds
  `engines/first/profiles/<profile>/plugin-data/gtmworks/data.db` and no `plugins/gtmworks/`; after the restore the mark is
  back and the fresh install's mounted plugin is offered.
- **How long a session stays an Owner's after the mark is taken off:** not at all. The tool reads the mark on every call,
  so the first call after the route answered is refused; the window is the route's own round trip.

# 5. Making the profile

The tool calls the Engine's own `hermes_cli.profiles.create_profile(name, soul)`, `seed_profile_skills`,
`set_profile_display_name` and `delete_profile`, the code `POST /api/profiles` runs. It copies the main Agent's tools, model and
Fallback model into the new profile (no write approval since #1483: the managed configuration holds both off), writes its start folder (`terminal.cwd`) and its Run key,
and the new profile answers a Run started right after, with no restart. `hermes_cli.profiles` is not a `ctx` method either:
a pin bump can move it.

# 6. What this means for the product

- **Build a new thing about Agents' work as a plugin of the installed Engine**, mounted with the install and enabled by the
  managed configuration ([ADR 0039](../adr/0039-a-new-feature-lives-in-one-of-three-homes.md)). Nothing is uploaded into a
  profile and no gateway is restarted.
- **Register a tool only for the profile that should have it**, by reading `hermes_constants.get_hermes_home()` in
  `register(ctx)`; a section of the system prompt may be registered for every profile.
- **Tell the plugin the person through its own route**, `POST /api/plugins/<name>/…?profile=<main profile>` with the Engine's
  key. A session's mark ends by itself; take it off when the person stops being an Owner.
- **Keep what it was told in `plugin-data/`** of the profile, never in the plugin's folder.
- **Nothing reaches the install.** The tool needs no address, key or database of gtmworks; the Engine's network stays as
  ADR 0018 keeps it.

# 7. The run

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
run api: http://172.29.121.10:8642/health 200
management: http://172.29.121.10:9119/api/profiles 200
env file: /tmp/gtmworks-engine-stack/plugin-tool.env
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
date 2026-12-01
network probe-plugin-tool-net: internal=true, holds probe-plugin-tool-engine, probe-plugin-tool-model
the Engine reaching an install stand-in at 172.19.0.2:8080: OSError
profiles: co-11111111111111111111111111111111 (the main Agent) and ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa (another Agent), made as lib/engine/agents.mjs makes one; no profile holds a copy of the plugin or a line of its own about it
the Engine's start loaded it for every profile: co-11111111111111111111111111111111's toolsets hold gtmworks true, ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa's hold it false
the rule in a Run's prompt: co-11111111111111111111111111111111 true, ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa true
the rule after the other Agent's instructions are replaced and its own settings try to disable the plugin: true
the plugin's route with no key: 401 {"error":"unauthenticated","detail":"Unauthorized","reason":"no_cookie","login_u
the plugin's route with a wrong key: 401 {"error":"session_expired","detail":"Unauthorized","reason":"invalid_or_expired_
the line route with no key: 401 {"error":"unauthenticated","detail":"Unauthorized","reason":"no_cookie","login_u
the line route with a wrong key: 401 {"error":"session_expired","detail":"Unauthorized","reason":"invalid_or_expired_
the line route for an unknown Card: 404 {"detail":"Card t_00000000 not found"}
the line route with a line that is no slug: 422
the Card's line to a slug: changed=true, tenant "rs-learning", comments [["gtmworks","Line changed: none -> rs-learning, by Omar Abdo"]]
the Card's line the same line again: changed=false, tenant "rs-learning", comments [["gtmworks","Line changed: none -> rs-learning, by Omar Abdo"]]
the Card's line to none: changed=true, tenant null, comments [["gtmworks","Line changed: none -> rs-learning, by Omar Abdo"],["gtmworks","Line changed: rs-learning -> none, by Mona Said"]]
the Card's events: ["created","edited","commented","edited","commented"]
counted with one search of the board's comments: 2
mark conversation-owner: {"ok":true,"session_id":"conversation-owner","until":1796145821.630083}
the tool named directly in a Run: events [], answer {"raw":"Tool 'gtmworks_make_agent' does not exist. Available tools: browser_exec, delegate_task, execute_code, manage_connections, memory, patch, read_file, search_files, skill_manage, skill_view, ski
Owner's session: events ["tool.started gtmworks_make_agent","tool.completed gtmworks_make_agent error=false"], answer {"success":true,"profile":"ag-cbfc3951e89947ed8ccae458197c9f6f"}
other session: events ["tool.started gtmworks_make_agent","tool.completed gtmworks_make_agent error=true"], answer {"success":false,"error":"Only an Administrator of this Company can make an Agent. Ask an Administrator to make it."}
the profile the tool made: listed=true; a Run on it right after: completed "the new Agent answers"
the rule in a board worker's prompt: true
after an Engine restart: marks ["conversation-owner"], the tool {"success":true,"profile":"ag-118c030128b248a58871b824e35e0232"}
after a new Engine container on the same volume: the tool {"success":true,"profile":"ag-72f2e8a9547e459c9b4ab930b490b340"}; the mounted plugin at /opt/hermes/plugins/gtmworks: __init__.py __pycache__ acts.py apps.py connections.py dashboard lines.py marks.py plugin.yaml removals.py servers.py settings.json; marks in /opt/data/profiles/co-11111111111111111111111111111111/plugin-data/gtmworks: data.db
ending: in 5 tries the first call after the mark was taken off was refused each time; the longest that call took from the route's answer to the refusal in the session: 273 ms, and no call in between succeeded
with tools.tool_search.enabled: off on the profile, the tool named directly: events ["tool.started gtmworks_make_agent","tool.completed gtmworks_make_agent error=false"], answer {"success":true,"profile":"ag-2d44422a66124f238bd9b36b4a543a26"}
probe complete
```

The run is the one `run.sh` printed on 2026-12-01 (#1156) with the plugin mounted from `lib/engine/gtmworks-plugin/` and the
managed configuration above. Since #1057 the make tool refuses until the Company's shared space holds its shared Skill,
which gtmworks makes with the Company's own profile before any Agent; the probe now writes that one folder
(`profiles/cs-<company id>/skills/company-knowledge`) before it calls the tool. The probe runs in a container on the
stack's network, so the addresses are the network's (`172.29.121.x` here); the Engine is the pinned image, unmodified, and nothing of an install is touched.

# 8. The install's backup and restore

`bash docs/engine-probes/plugin-tool/install-backup.sh` (commit first: it runs HEAD; about 20 minutes, most of it the
install's image builds). It needs the ports a source install takes on `127.0.0.1` free.

The script was updated for the plugin's new place at #1056: it places nothing in the profile, marks a session, takes the
install's own backup, removes the install, installs again and restores, and reads the mark and the mounted plugin's toolset
back. The archive it checks holds `engines/first/profiles/<profile>/plugin-data/gtmworks/data.db` and no
`plugins/gtmworks/`. It was not re-run for this ticket; the probe above and the install proof's backup area cover the same
answers, and the script prints its own run next time it is run.

# 9. How the release places the plugin (#1056)

The product's plugin is `lib/engine/gtmworks-plugin/` (plugin and toolset `gtmworks`, tool `gtmworks_make_agent`). An
install mounts it read-only at `/opt/hermes/plugins/gtmworks` (`scripts/engine-template.yml`) and the managed configuration
enables it for every profile with the disabled list pinned empty (`scripts/engine-managed.yml`). The Engine's own start
loads it; gtmworks uploads nothing, writes no profile line and restarts no gateway. The first start after the update takes
out what earlier releases wrote once: the old per-profile copy of the plugin, the profile's line enabling it, and the
section of the instructions gtmworks kept (`lib/profile-cleanup.mjs`, measured in the install proof's update area).

# 10. The check at each Engine pin bump (#887)

**Run this probe again at each Engine pin bump**, before the release that carries the new pin: `sh
docs/engine-probes/plugin-tool/run.sh`, then the install proof's agents and backup areas (`./ci.sh install agents`,
`./ci.sh install backup`). A step that answers otherwise than sections 1 to 9 blocks the bump until the plugin follows the
Engine. The main Agent makes an Agent only through this plugin since #887 (no tool is described in a Run's instructions for
it and no reply is read for one), so a broken plugin means no Agent can be made from a Conversation.

The plugin leans on these, on `v0.23.0`. The session it reads is the documented field (section 2); the profile, the
platform, making a profile and the bundled plugin place are Engine internals, and every row is behaviour a pin bump may
move. The run above is what says it did not:

| What the plugin uses (as `lib/engine/gtmworks-plugin/` names it) | For |
| --- | --- |
| `ctx.register_tool(name, toolset, schema, handler, description)`, and the `session_id` keyword the dispatcher passes the handler (section 1) | registering `gtmworks_make_agent` in toolset `gtmworks`, and knowing the Run's session |
| `ctx.register_system_prompt_section(id, content)` | the publishing-and-spending rule in every session's prompt |
| `hermes_constants.get_hermes_home()` in `register(ctx)` | offering the tool on the main Agent's profile alone |
| A bundled plugin under `/opt/hermes/plugins/<name>/` named in the managed `plugins.enabled`, with `plugins.disabled: []` | the plugin arriving with the install, loading for every profile, and no profile switching it off |
| A `dashboard/plugin_api.py` beside a `dashboard/manifest.json`, whose FastAPI `router` the management listener mounts at `/api/plugins/gtmworks/` behind the Engine's key | the marks route (`owner-sessions`: `POST`, `GET`, `DELETE ?person=`), and the acts route (`GET /agent-acts`, with `after` for the next page, #1134) |
| `plugins.plugin_storage.plugin_db(name)` | the marks and the team tools' acts, in `<profile>/plugin-data/gtmworks/data.db`; opened in `store.py` alone, which tries again when several first openings of a new store meet and Hermes answers one `database is locked` (#4962, `docs/engine-probes/plugin-store/run.sh`, run by `./ci.sh plugin-store`) |
| `hermes_cli.profiles`: `list_profiles()`, `create_profile(name, soul, description)`, `seed_profile_skills(path, quiet)`, `set_profile_display_name(name, display)` and `delete_profile(name, yes)` | a taken name, making the profile, its Skills, the name people call it, and removing a half-made one; `list_profiles()` and `set_profile_display_name` also rename an Agent from its page in Settings, its id kept (names.py, #1569) |
| `hermes_cli.config.read_user_config_raw(path)`, `utils.atomic_yaml_write(path, data, sort_keys)` and `hermes_constants.get_hermes_home()` | reading the main Agent's `config.yaml` and writing the new profile's `platform_toolsets.api_server`, `approvals`, `bot_desktop`, `agent.disabled_toolsets` and `terminal.cwd` |
| `hermes_cli.web_routers.profiles._write_profile_model(profile_dir, provider, model)` | one Agent's model, written as the settings screen's `PUT /api/profiles/<name>/model` writes it (#1134) |
| `hermes_cli.profiles.get_profile_dir(name)` and `utils.atomic_write_text(path, content)` | one Agent's `config.yaml` keys and `SOUL.md` instructions, through the same read-and-write the screens use (#1134) |
| A profile's `config.yaml` `mcp_servers` entries, the `.env` lines an entry names by `${NAME}`, and `mcp-tokens/<App>.json` | the Apps the give tool and the make tool give another Agent: the entry and its keys, never a browser sign-in's token (#1135, `docs/engine-probes/copied-app.md`) |
| `gateway.run._profile_runtime_scope`, `tools.mcp_tool_discovery.reconcile_mcp_servers_with_config` | a given App connected at the other Agent's next turn, through the restart the plugin already asks for a saved command server (#1108, #1135) |
| `hermes_cli.inventory.build_model_options_payload`, `load_picker_context` and `hermes_cli.web_server_profiles._config_profile_scope` | the Provider and model list the Fallback picker offers for the Agent's profile, which a Fallback model is checked against (#1134) |
| `API_SERVER_KEY` in the Engine's environment, read by the Run API from a profile's `.env` | the new profile taking Runs on the Engine's key |
| A Run's `tool.started` and `tool.completed` events naming the tool | gtmworks seeing the tool's call end and adding the Agent it made |
| The tool deferred behind `tool_search` and called through `tool_call` | the main Agent finding the tool its standing instructions name |
| `hermes_cli.kanban_db`: `init_db()`, `write_txn(conn)`, `add_comment(conn, task, author, body)` (a savepoint inside the open transaction), `_append_event(conn, task, kind, payload)` and `notify_task_updated(conn, task, fields)`; `hermes_cli.kanban_db_connect.connect()` for the default board; the `tasks.tenant`, `tasks.status` and `task_comments` columns | the line route: a Card's tenant set and its comment added in one transaction, an `edited` event and the board's observers told after it commits (#1156, `lines.py`) |
| The same `hermes_cli.kanban_db` calls (`init_db`, `write_txn`, `_append_event`, `notify_task_updated(conn, task, fields, board=)`) and `kanban_db_connect.connect()`; the `tasks.title` and `tasks.body` columns; an `edited` event's JSON payload kept and answered as written by `GET /api/plugins/kanban/tasks/{id}` | the edit route (`POST /card-edits`): a Card's title or body set over the text the person read and an `edited` event `{fields, by}` naming them, in one transaction, the observers told after it commits (#2977, `edits.py`); not yet run on the pinned Engine, so its next run checks it |
| `hermes_cli.web_server_profiles._profile_scope(profile)` (a missing profile answers 404 `Profile '<name>' does not exist.`), `tools.skill_manager_tool._find_skill(name)` and `_delete_skill(name, absorbed_into)`, `hermes_cli.web_routers.skills._clear_skills_prompt_cache()` | the line-skill route: a removed line's own Skill, `line-<slug>`, deleted from the Company's shared space `cs-…` as the dashboard's own Skill routes reach a profile's Skills (#1160, `lines.py`, section 12) |

# 11. A Card's line and the comment that counts it (#1156)

The Engine keeps a Card's Business line as its task's `tenant` (spec #1050) and its own Kanban routes set it only when a
Card is made. gtmworks's plugin answers `POST /api/plugins/gtmworks/card-lines` on the management listener, behind the
Engine's key, with `{card, line, person}`: `line` is a line's slug (lowercase letters and digits joined by single
hyphens, at most 64 characters, never `none`) or `null` for Whole Company. In one write transaction on the Engine's
default board it sets the tenant, records an `edited` event and adds one comment (`lines.py`); a comment that cannot be
written leaves the line as it was. gtmworks reaches it through the board's handle (`board.changeLine`, `lib/engine/plugin.mjs`
`changeCardLine`) on the Engine's root profile, as the board is the Engine's and not one profile's.

**The comment form**, under the author `gtmworks`, one line:

```
Line changed: <old> -> <new>, by <person>
```

`<old>` and `<new>` are a line's slug, or `none` for Whole Company; an old value that is not a line (a name from before
lines) is written as the Card held it, on one line. `<person>` is the name gtmworks sends, on one line. A call naming the
line the Card already has changes nothing and adds no comment, so each comment is one change.
The form is made to be counted by its start; it is not a format to read the lines back from, since an old name or a
person's name may itself hold ` -> ` or `, by `.

**Counting them** is a plain search of the board's comments: every comment whose author is `gtmworks` and whose body
starts with `Line changed: `. On the Engine's database, `SELECT count(*) FROM task_comments WHERE author = 'gtmworks' AND
body LIKE 'Line changed: %'`; through the Engine's routes, the same test over each Card's `comments`
(`GET /api/plugins/kanban/tasks/<id>`).

| Answer | When |
| --- | --- |
| 200 `{ok: true, card, old, new, changed: true, comment: {id, author, body}}` | the line changed |
| 200 `{ok: true, card, old, new, changed: false, comment: null}` | the Card already had that line |
| 401 | no key or a wrong key (the management listener's own check) |
| 404 `Card <id> not found` | the board holds no such Card |
| 409 `Card <id> is archived and keeps its line` | an archived Card |
| 422 | a line that is no slug, or no person |

No table of gtmworks and no worker loop is added: the line lives in the Engine's own `tasks.tenant` and the count in its
own `task_comments` (ADR 0033, ADR 0039). The route is part of the check at each Engine pin bump (section 10).

# 12. A removed line's own Skill (#1160)

An Administrator removes a Business line only while no open Card carries it (spec #1050). gtmworks then deletes the
line's own Skill, `line-<slug>`, from the Company's shared space, and writes the business-lines Skill whole without the
line. The Engine's dashboard makes (`POST /api/skills`) and rewrites (`PUT /api/skills/content`) a Skill but has no route
that deletes one; `POST /api/skills/hub/uninstall` is for a Skill the hub installed. gtmworks's plugin answers `DELETE
/api/plugins/gtmworks/line-skills?space=<cs-…>&slug=<slug>` on the management listener, behind the Engine's key: under the
space's profile scope, as the dashboard's own Skill routes reach a profile's Skills, it finds `line-<slug>` and deletes it
with the Engine's own `_delete_skill`, a person's prune (`absorbed_into` empty), then clears the skills prompt cache
(`lines.py` `remove_skill`). It deletes nothing but a `line-<slug>` Skill of a `cs-<32 hex>` space. gtmworks reaches it
through the shared space's handle (`skills.removeLineSkill`, `lib/engine/plugin.mjs` `removeLineSkill`).

| Answer | When |
| --- | --- |
| 200 `{ok: true, space, slug, removed: true}` | the line's own Skill was deleted |
| 200 `{ok: true, space, slug, removed: false}` | the space holds no such Skill: a removal sent again answers the same |
| 401 | no key or a wrong key (the management listener's own check) |
| 404 `Profile '<space>' does not exist.` | the Engine has no such space |
| 422 | a space that is no shared space, or a slug that is no slug (`none` included) |
| 500 | the Engine's `_delete_skill` refused (its message as the detail) |

Measured on 2026-12-02 on the pinned image, with the plugin mounted as section 1 mounts it, by the steps `plugin-tool/probe.mjs`
runs under this heading, run alone against `stack.sh` (the rest of the probe was not run again for this route):

```
the line-skill route with no key: 401 {"error":"unauthenticated","detail":"Unauthorized","reason":"no_cookie","login_u
the line-skill route with a wrong key: 401 {"error":"session_expired","detail":"Unauthorized","reason":"invalid_or_expired_
the line-skill route for a profile that is no shared space: 422
the line-skill route for a slug that is no slug: 422
the line-skill route for none: 422
the line-skill route for a space the Engine does not have: 404 {"detail":"Profile 'cs-ffffffffffffffffffffffffffffffff' does not exist."}
the line's own Skill removed: {"ok":true,"space":"cs-6925368d2e004d6a82811716e6228ae8","slug":"probe-line","removed":true}; then its content 404, business-lines 200
removed again: {"ok":true,"space":"cs-6925368d2e004d6a82811716e6228ae8","slug":"probe-line","removed":false}
```

No table of gtmworks and no worker loop is added: the line's Skills live in the Engine's shared space (ADR 0033, ADR
0039). The route is part of the check at each Engine pin bump (section 10).

## What a page's sidebar shows of its Agents (#4510)

`GET /abouts` and `GET /projects` (each `?profile=…&profile=…`, up to 100) tell many Agents' descriptions and projects in one
answer (`roster.py`). They lean on `hermes_cli.profiles` `read_profile_meta`, `get_profile_dir` and `profile_exists`, and on
`hermes_cli.projects_db` `connect_closing`, `list_projects` and `get_active_id`, which `GET /api/profiles` and the chat
socket's `projects.list` are made of. A profile the Engine does not have is left out. `./ci.sh plugin-before` runs both on the
pinned Engine.

## Many Tasks of a board in one answer (#4510)

`GET /cards?board=…&task=…&task=…` (up to 200) tells of each Task named its title and status, its links, its events and its
Runs (`cards.py`), the part of `GET /api/plugins/kanban/tasks/{id}` a board's read needs. It leans on `hermes_cli.kanban_db`
`init_db`, `board_exists`, `read_board_metadata`, `get_task`, `parent_ids`, `child_ids`, `list_events` and `list_runs`, and on
`hermes_cli.kanban_db_connect` `connect`. A Task the board does not hold is left out. `./ci.sh plugin-before` runs it on the
pinned Engine.

## Which Agents wrote nothing (#4510)

`GET /session-marks?seen=<profile>~<mark>&…` (up to 100) answers `{unchanged:[…]}`: the profiles whose session store is as it
was when `GET /session-list` gave that mark. It leans on `hermes_cli.web_server_sessions` `_session_db_path_for_profile`, as
`/session-list` does. `./ci.sh plugin-before` runs it on the pinned Engine.
