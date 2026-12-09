# Does an App added, removed or changed reach an open Conversation, and does a re-added server run its new command? (#2253)

**Yes, on the Conversation's next turn, with no new Conversation; and the re-added server is a new process with the new
arguments.** Measured on 2026-12-09 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`, gtmworks's plugin
mounted and enabled as an install holds it, and this folder's `server.py` as the App.

Run it again with `sh docs/engine-probes/app-reload/run.sh` (about four minutes): it stands up the throwaway Engine of
`docs/engine-probes/engine-stack/`, runs `app-reload/probe.mjs`, prints the lines below and removes everything it made.
On a rootless Docker it also needs `STACK_INTERNAL=0 STACK_PUBLISH=1 STACK_SUBNET=10.87.9`, as the `engine-stack/`
header says. An answer other than the recorded one exits non-zero.

# 1. What the Engine answered

Profile `alpha` has the stand-in `standin` (`python3 /opt/probe/server.py <arg>`), added through the Engine's own server
route and turned on in `config.yaml` as gtmworks adds it, and removed with that route. Its one tool, `stamp`, answers
the argument it was started with, `argv`, and its process id.

| Step | Answer |
| --- | --- |
| A Conversation's turn runs with no App yet | completed |
| The App is added and the plugin's route asked (`POST /api/plugins/gtmworks/server-restarts?profile=alpha {server: standin}`) | 200 `{ok: true, server: "standin", asked: <time>}` |
| That Conversation's next turn calls `mcp__standin__stamp` | **the new server answers: `argv=["one"]`**, with no new Conversation |
| The App is removed and added again under the same name with one more argument; the plugin is asked again | 200 |
| The same Conversation's next turn calls it | **`argv=["two"]`, from a new server process** (pid 456 → 483) |
| A Conversation opened after the change calls it | `argv=["two"]` |
| The App's own Test (`POST /api/mcp/servers/standin/test`) after the change | lists `stamp` |
| The App is removed and the plugin asked; the open Conversation's next turn calls it | **no call**: the removed App is gone from its tools |

# 2. Why, and what the plugin does

- **Where a Conversation's tools come from.** The Engine builds a session's tool list when its agent is made and keeps
  it for later turns (`agent/turn_context.py` `_refresh_mcp_tools_between_turns`), so a server added to the profile after
  that is not in the list, and one saved again under the same name keeps its old process (the Engine's reconcile compares
  server names only, `gateway/run_profile_reconcile.py` `_mcp_config_reconciler`).
- **The Engine's own reload.** `reload.mcp` on the gateway's session socket (`gateway/session_ancillary.py`) reconciles
  the profile's servers and runs `_mcp_reload_refresh_cached_agents` (`gateway/run_turn.py`); `/reload-mcp` does the same
  for one chat. gtmworks has no session socket, so its plugin does the same in the profile's own process
  (`lib/engine/gtmworks-plugin/servers.py`): at a turn start or the previous turn's end, when no Run of the profile is in
  progress, it stops the asked live servers, reconciles every enabled entry from disk with the Engine's own
  `reconcile_mcp_servers_with_config`, reprobes tool availability, and calls the Engine's own
  `_mcp_reload_refresh_cached_agents` for the profile.
- **The next turn, while the profile is idle.** The reload is made at a turn boundary of the profile only when no other
  turn of that profile is in progress (the rule the #1108 restart already follows), so the connection is there before the
  Conversation's next turn starts; the Engine's own between-turns tool refresh then has the server's tools
  (`agent/turn_context.py` `_refresh_mcp_tools_between_turns`). The recorded run is one turn after the App was added, not
  two. A turn that overlaps another turn of the profile keeps the definition it started with until the profile is idle
  again: the reload never stops a server another Run is calling.
- **A changed definition.** The reconcile connects a server that is still in `mcp_servers` from its current entry; the
  plugin stops it first if it is live, so Remove then Add under the same name is a new process with the new arguments.
- **gtmworks asks after every app write.** `lib/engine/apps.mjs` asks the plugin after an App is added, turned on or
  installed again (a catalogue field replaced), after an Address server is added or changed, after a command server's
  entry or keys are saved again, and after it is turned off or removed; the main Agent's give tool asks for the Agent it
  gives to (`apps.py`, `servers.ask_in`). The App's own Test and the Conversation's tools then agree: both read the entry
  the Engine holds now.
