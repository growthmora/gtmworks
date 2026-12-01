# Can a tool an Engine plugin registers know which person it works for? (#828, #829; the plugin's new place, #1056)

Yes. Measured on 2026-11-26 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the Engine's network closed to all but the fake model.

gtmworks's plugin (`lib/engine/gtmworks-plugin/`) arrives with the install, mounted read-only where the Engine scans its
bundled plugins, and the managed configuration enables it for every profile (scripts/engine-template.yml,
scripts/engine-managed.yml; probe #1039, `docs/engine-probes/profile-setup.md`, questions 3 and 4). The Engine loads it for
every profile at its start: no file and no write lands in a profile, nothing restarts a gateway, and what a release changes
in the plugin arrives with the update's own start of the Engine. The plugin registers three things: the publishing-and-spending and doing-the-work rules as a section of every session's system prompt, the main Agent's team tools (`gtmworks_make_agent`, and `gtmworks_change_agent_setting` since #1134) on the main Agent's profile only (`co-<company id>`), and its own route on the management listener. gtmworks tells the plugin, through that route, that one session is an Owner's; the tools read that mark from the plugin's data in the Engine's own volume, so they decide with no call out of the Engine. In that session a tool acts; in any other it refuses with a reason the Agent can say. Each act a team tool carried out is kept there too, and gtmworks reads it through the same route and writes the Activity log entry with the Administrator's name.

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
| The plugin mounted at `/opt/hermes/plugins/gtmworks`, `plugins.enabled: [gtmworks]` and `plugins.disabled: []` in the managed file, no restart | The Engine's start loads it for every profile. The main Agent's profile (`co-…`) is offered toolset `gtmworks` with the tool; another Agent's (`ag-…`) is offered neither. No profile holds a file of the plugin or a `plugins` line of its own. |
| The publishing-and-spending rule in a Run's prompt on `co-…` and `ag-…` | Both sessions' system prompts hold `## Publishing and spending`, on every profile. |
| The rule after `ag-…`'s own `plugins.disabled [gtmworks]` is written through the dashboard's route and its instructions are replaced | The managed `plugins.disabled: []` wins and the rule stays; the write saves nothing. |
| The plugin's route with no key / a wrong key | 401 `unauthenticated` / 401 `invalid_or_expired` |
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
  names it for every profile (a bundled plugin of its kind is still opt-in; #1039, question 3). `plugins.disabled: []` is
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
`set_profile_display_name` and `delete_profile`, the code `POST /api/profiles` runs. It copies the main Agent's tools, model,
Fallback model, approvals and learning mode into the new profile, writes its start folder (`terminal.cwd`) and its Run key,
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
run api: http://172.23.0.10:8642/health 200
management: http://172.23.0.10:9119/api/profiles 200
env file: /tmp/gtmworks-engine-stack/plugin-tool.env
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
date 2026-11-29
network probe-plugin-tool-net: internal=true, holds probe-plugin-tool-engine, probe-plugin-tool-model
the Engine reaching an install stand-in at 172.23.0.2:8080: OSError
profiles: co-11111111111111111111111111111111 (the main Agent) and ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa (another Agent), made as lib/engine/agents.mjs makes one; no profile holds a copy of the plugin or a line of its own about it
the Engine's start loaded it for every profile: co-11111111111111111111111111111111's toolsets hold gtmworks true, ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa's hold it false
the rule in a Run's prompt: co-11111111111111111111111111111111 true, ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa true
the rule after the other Agent's instructions are replaced and its own settings try to disable the plugin: true
the plugin's route with no key: 401 {"error":"unauthenticated","detail":"Unauthorized","reason":"no_cookie","login_u
the plugin's route with a wrong key: 401 {"error":"session_expired","detail":"Unauthorized","reason":"invalid_or_expired_
mark conversation-owner: {"ok":true,"session_id":"conversation-owner","until":1795967836.7752035}
the tool named directly in a Run: events [], answer {"raw":"Tool 'gtmworks_make_agent' does not exist. Available tools: browser_exec, delegate_task, execute_code, manage_connections, memory, patch, read_file, search_files, skill_manage, skill_view, ski
Owner's session: events ["tool.started gtmworks_make_agent","tool.completed gtmworks_make_agent error=false"], answer {"success":true,"profile":"ag-ffe9b2da2ab442bebbecd4b416c8c2dd"}
other session: events ["tool.started gtmworks_make_agent","tool.completed gtmworks_make_agent error=true"], answer {"success":false,"error":"Only an Administrator of this Company can make an Agent. Ask an Administrator to make it."}
the profile the tool made: listed=true; a Run on it right after: completed "the new Agent answers"
the rule in a board worker's prompt: true
after an Engine restart: marks ["conversation-owner"], the tool {"success":true,"profile":"ag-c1ea9fdd49d5432ab1b38e45e2008a3e"}
after a new Engine container on the same volume: the tool {"success":true,"profile":"ag-e50604ab6bbd44e99d6cdc8d7cced5c0"}; the mounted plugin at /opt/hermes/plugins/gtmworks: __init__.py dashboard marks.py plugin.yaml; marks in /opt/data/profiles/co-11111111111111111111111111111111/plugin-data/gtmworks: data.db
ending: in 5 tries the first call after the mark was taken off was refused each time; the longest that call took from the route's answer to the refusal in the session: 164 ms, and no call in between succeeded
with tools.tool_search.enabled: off on the profile, the tool named directly: events ["tool.started gtmworks_make_agent","tool.completed gtmworks_make_agent error=false"], answer {"success":true,"profile":"ag-238391f1405e44efa5d9f09644ca76c8"}
probe complete
```

The run is the one `run.sh` printed on 2026-11-29 with the plugin mounted from `lib/engine/gtmworks-plugin/` and the
managed configuration above. The probe runs in a container on the stack's network, so the addresses are the network's
(`172.23.0.x` here); the Engine is the pinned image, unmodified, and nothing of an install is touched.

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
| `plugins.plugin_storage.plugin_db(name)` | the marks and the team tools' acts, in `<profile>/plugin-data/gtmworks/data.db` |
| `hermes_cli.profiles`: `list_profiles()`, `create_profile(name, soul, description)`, `seed_profile_skills(path, quiet)`, `set_profile_display_name(name, display)` and `delete_profile(name, yes)` | a taken name, making the profile, its Skills, the name people call it, and removing a half-made one |
| `hermes_cli.config.read_user_config_raw(path)`, `utils.atomic_yaml_write(path, data, sort_keys)` and `hermes_constants.get_hermes_home()` | reading the main Agent's `config.yaml` and writing the new profile's `platform_toolsets.api_server`, `approvals`, `bot_desktop`, `agent.disabled_toolsets` and `terminal.cwd` |
| `hermes_cli.web_routers.profiles._write_profile_model(profile_dir, provider, model)` | one Agent's model, written as the settings screen's `PUT /api/profiles/<name>/model` writes it (#1134) |
| `hermes_cli.profiles.get_profile_dir(name)` and `utils.atomic_write_text(path, content)` | one Agent's `config.yaml` keys and `SOUL.md` instructions, through the same read-and-write the screens use (#1134) |
| A profile's `config.yaml` `mcp_servers` entries, the `.env` lines an entry names by `${NAME}`, and `mcp-tokens/<App>.json` | the Apps the give tool and the make tool give another Agent: the entry and its keys, never a browser sign-in's token (#1135, `docs/engine-probes/copied-app.md`) |
| `gateway.run._profile_runtime_scope`, `tools.mcp_tool_discovery.reconcile_mcp_servers_with_config` | a given App connected at the other Agent's next turn, through the restart the plugin already asks for a saved command server (#1108, #1135) |
| `hermes_cli.inventory.build_model_options_payload`, `load_picker_context` and `hermes_cli.web_server_profiles._config_profile_scope` | the Provider and model list the Fallback picker offers for the Agent's profile, which a Fallback model is checked against (#1134) |
| `API_SERVER_KEY` in the Engine's environment, read by the Run API from a profile's `.env` | the new profile taking Runs on the Engine's key |
| A Run's `tool.started` and `tool.completed` events naming the tool | gtmworks seeing the tool's call end and adding the Agent it made |
| The tool deferred behind `tool_search` and called through `tool_call` | the main Agent finding the tool its standing instructions name |
