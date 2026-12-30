# Can an Agent have a plugin of Hermes's catalogue, with nobody else noticing when it breaks? (#4564, ADR 0087)

**Yes, on the one Agent, with no start of the Engine and no Turn cut.** Measured on 2026-12-24 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin and managed configuration mounted as an install mounts them and the
fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/agent-plugins/run.sh` (about six minutes; `PROBE_ONLY=breaks` asks one part). An answer
other than the recorded one exits non-zero. The stack has no route out: `fixtures.sh` makes the plugins, each a git repository
and a line in the Engine's own catalogue. The press is gtmworks's own driver (`lib/engine/agent-plugins.mjs`).

## 1. The answers

| | Question | Answer |
| --- | --- | --- |
| P1 | Does gtmworks's own plugin load with no list naming it? | Yes: its kind is `backend`. The profile's own `plugins.enabled` is then the profile's. |
| P2 | What does the box hold before anything is installed? | The name, what it does, its maintainer, its tier, the tools it adds, the scan's result, and each key it needs with whether the Agent has it. |
| P3 | And after the press? | On in 4 to 5 s. The same turn calls the new tool, with its key, in a private Conversation and in a Team chat. A chat of the other kind, open before the install, has it on its next turn. |
| P4 | Turns running beside it? | Another Agent's and the same Agent's, 12 calls each, ended whole: every call answered. |
| P5 | Where is the key? | In the Agent's own `.env` and nowhere else: no other file, no request to the model, no log. |
| P6 | One that raises, ends its process, or never comes back as it starts? | Each is switched off again, in 4, 5 and 17 s, and the waiting box closes as `broken`. The gateway and the management process are the same processes after it, and the Turns beside it ended whole. |
| P7 | A tool that ends the plugins' process in the middle of a Turn? | The call is answered with an error. The next turn has both plugins' tools again. |
| P8 | The switch, and Remove? | Off, its tool is gone from the open chats' next turn; on, it is back. Removed, its files, its line and the key typed for it are gone. Another Agent never had one. |
| P9 | Those not offered, asked for by name? | Refused with why, by the tool and by the install alike: `desktop`, `platform`, `terminal`, `pays`, and `incompatible` for one with the name of a plugin the Engine has already, a memory store or a model provider. So are one the scan calls dangerous, another commit than the box showed, and a key the plugin does not declare. |
| P10 | One the scan has a warning of, and "Not now"? | The box says what was found. Passed over, it is not offered again in that chat. |
| P11 | A package with a server of tools and a Skill, and no Python? | Both work in the open chats. One whose server does not answer, and one that adds nothing, are switched off with why. |
| P12 | One that names a Python package? | With no route out it is not installed, nothing is left of it, and the others go on. With one: section 3. |
| P13 | A plugin's tool in a Run an outside system's event started? | Refused. |
| P14 | The Engine started again, with a plugin that no longer fits it? | The others run. That one does not, and says `requires hermes >=99.0.0, running 1.1.0`. |
| P15 | One the Engine's own update switched off? | Off, with Hermes's own reason. A later update it fits switches it on again. |
| P16 | The rule over the whole catalogue the image ships (3,332 plugins)? | 2,457 offered; 579 are for the Desktop screen, 149 read as paying, 120 add a platform and 27 move the terminal. The probe names some of each. |
| P17 | The plugins Hermes puts in every profile by itself since v1? | None: `security.allow_lazy_installs` is off in the managed file, so each profile's answer is `denied`. |
| P17 | A plugin with a key, installed while another one runs? | It has its key: the plugins' process is started anew for it, with both. A process already up has only the keys of its start. |
| P18 | An install that nobody finished proving, as when gtmworks stops half way? | It runs, on trial. When its time is over (4 minutes) the Engine switches it off by itself, in both processes, and the other plugin goes on. |

## 2. What the design leans on

Check these at each bump of the Engine pin; the probe asks each of them.

- `hermes_cli/plugins_discovery.py` `gate_manifest`: a bundled plugin of kind `backend` loads with no list; a managed
  `plugins.enabled` replaces a profile's (`managed_scope.py`), which is why none is held.
- `hermes_cli/plugin_isolation.py`, `plugin_host.py`: `plugins.isolation: host`. A host that dies is started again by Hermes, a
  few times within its window; a plugin that ends it while it loads stays out.
- `plugin_host.py` `PluginHost`: its process's environment is written once, at its start; `pid`, `shutdown`, and the calls it is
  answering (`_channel._pending`), which are waited for, 20 s at most, before it is started anew.
- `hermes_cli/plugins_loader.py` `_load_plugin` and `plugins_ledger.py` `unload`: one plugin, under the manager's own lock.
  `activate_plugin_now` and the gateway's `reload-plugins` were not used: both unload every plugin of the profile, gtmworks's
  too, whose count of the running Turns is in that process.
- `hermes_cli/plugins_cmd_catalog.py` `install_catalog_entry`, with `before_swap`, which sees the files before the scan and
  before one is in the profile; `plugins_cmd.py` `_activate_key`; `plugins_cmd_remove.py` `dashboard_remove_user_plugin`.
- `hermes_cli/plugin_isolation_audit.py` `audit_plugin_dir`: the calls a plugin's code makes, read without running it.
- `tui_gateway/methods_tools.py` `refresh_plugin_sessions` and `tools/mcp_tool_agent.py` `refresh_agent_mcp_tools`: the open
  chats given the new tools.
- `pm/plugin_eviction.py`: `plugins.disabled_by_update`, the update's own record.

## 3. A Python package, with a route out

Asked once by hand on 2026-12-24, on the same stack given a route to the package index, as an install's Engine has. The plugin
`probe-needs` names one package.

- The install took 27 s: Hermes resolves the package with everything the Engine runs on and builds a second environment, 621 MB
  in the Engine's volume.
- Neither process of the Engine was started again. Its plugin host was, and the tool that imports the package answered in the
  next Run, beside the other plugin's.
- A plugin that no longer fits the Engine and is still switched on makes Hermes refuse the next one that names a package. The box
  shows Hermes's sentence, which names the one in the way.
