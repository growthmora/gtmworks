# Does an App added, removed or changed reach an open Conversation, and does a re-added server run its new command? (#2253, #4450)

**Yes, on the Conversation's next turn, with no new Conversation, in every kind of Conversation gtmworks has; and the
re-added server is a new process with the new arguments.** Measured on 2026-12-23 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`, gtmworks's plugin mounted and
enabled as an install holds it, and this folder's `server.py` as the App.

The first record (2026-12-09, #2253) asked only a Run's own session, which reads its profile at every turn, and wrote its
answer down for every Conversation. It was wrong for the two kinds a person talks in: the same probe on the plugin as it
was then answers `no call` for a private Conversation and for the Team chat (section 3).

Run it again with `sh docs/engine-probes/app-reload/run.sh` (about a minute and a half): it stands up the throwaway Engine
of `docs/engine-probes/engine-stack/`, runs `app-reload/probe.mjs`, prints the lines below and removes everything it made.
On a rootless Docker it also needs `STACK_INTERNAL=0 STACK_PUBLISH=1 STACK_SUBNET=10.87.9`, as the `engine-stack/`
header says. An answer other than the recorded one exits non-zero.

# 1. What the Engine answered

Profile `alpha` has the stand-in `standin` (`python3 /opt/probe/server.py <arg>`), added through the Engine's own server
route and turned on in `config.yaml` as gtmworks adds it, and removed with that route; the plugin's route is asked after
each (`POST /api/plugins/gtmworks/server-restarts?profile=alpha {server: standin}`). Its one tool, `stamp`, answers the
argument it was started with, `argv`, and its process id. The model reaches it as it does on an install, where the
Engine keeps an App's tools behind its `tool_search`: a search, then the Engine's `tool_call`. Four Conversations are open, with a turn behind them, before the
App exists, each made as gtmworks makes it:

- **private**: `session.create` on the management socket, as `lib/engine/turns/open.mjs` sends it;
- **private, its own model**: the same, then `config.set {key: model, value: fake-model-b}` for that session alone;
- **Team chat**: `lib/engine/bot-chat.mjs` itself (`openBotChat`, then `sendBotChat` for each turn);
- **Run's session**: a session a Run on the Run API made.

| Step, then the next turn of each searches for `mcp__standin__stamp` and calls it | Private | Private, its own model | Team chat | Run's session |
| --- | --- | --- | --- | --- |
| The App is added | `argv=["one"]` | `argv=["one"]`, asked of `fake-model-b` | `argv=["one"]` | `argv=["one"]` |
| It is removed and added again under the same name with another argument | `argv=["two"]`, a new process | the same, `fake-model-b` | `argv=["two"]`, a new process | `argv=["two"]`, a new process |
| The Engine restarts, with nothing asked since | `argv=["two"]` | `argv=["two"]`, `fake-model-b` | `argv=["two"]` | `argv=["two"]` |
| The App is removed | no call | no call, `fake-model-b` | no call | no call |

A Conversation opened after the change calls it with `argv=["two"]`, and the App's own Test
(`POST /api/mcp/servers/standin/test`) lists `stamp`.

# 2. Why, and what the plugin does

- **Where a Conversation's tools come from.** The Engine builds a session's tool list when its agent is made and keeps
  it for later turns (`agent/turn_context.py` `_refresh_mcp_tools_between_turns`), so a server added to the profile after
  that is not in the list, and one saved again under the same name keeps its old process (the Engine's reconcile compares
  server names only, `gateway/run_profile_reconcile.py` `_mcp_config_reconciler`).
- **The Engine's own reload.** `reload.mcp` on the gateway's session socket (`gateway/session_ancillary.py`) reconciles
  the profile's servers and runs `_mcp_reload_refresh_cached_agents` (`gateway/run_turn.py`); `/reload-mcp` does the same
  for one chat. gtmworks is no client of that socket, so its plugin does the same in the profile's own process
  (`lib/engine/gtmworks-plugin/servers.py`): at a turn start or the previous turn's end, when no Run of the profile is in
  progress, it stops the asked live servers, reconciles every enabled entry from disk with the Engine's own
  `reconcile_mcp_servers_with_config`, reprobes tool availability, and calls the Engine's own refresh of the profile's
  open sessions, where each kind of Conversation's agent lives:
  - **A Run's session** is the gateway's: `_mcp_reload_refresh_cached_agents`. Its tool selection is read from the
    profile at every turn.
  - **A private Conversation** is run by the management process (`tui_gateway`), which has no gateway runner, so that
    refresh found nothing there. Its own is `_refresh_live_sessions(home)` (`tui_gateway/methods_tools.py`), the one the
    management socket's `reload.mcp` makes, which also selects the profile's servers again; the agent keeps the
    selection it was built with otherwise. The method itself is not called: it stops every profile's servers first.
  - **The Team chat** is the gateway's, on a policy kept from when the chat was made (`gateway/session_policy.py`). It is
    made with `follow_profile_config: true` already, but the sections that follow (`FOLLOW_SECTIONS`) leave out
    `mcp_servers`, so an App added later is in no turn's selection. The Engine reads them again only in
    `gateway/session_policy_refresh.py`, for a client of the gateway's own session socket (`session.resume`,
    `reload.mcp`), and refuses while a turn runs. So each of the chat's turns starts by asking that module's own
    `refreshed_policy(..., mcp_only=True)` for the servers of now, and hands them to the turn's agent
    (`refresh_agent_mcp_tools`). The chat's kept policy is left as it is and asked at every turn, so a chat left behind
    before this change is right at its next turn, as the restart row shows.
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

# 3. What #4450's brief proposed, measured

- **`follow_profile_config: true` on `session.create` changes nothing here.** A private Conversation made with it, on the
  plugin as it was, made `no call` on both turns after the App was added, as one made without it. On the management
  socket the field marks the session's row so that a resume takes the profile's model (`tui_gateway/agent_factory.py`);
  it selects no tools. gtmworks does not send it: a private Conversation would then follow the profile's model.
- **`session.resume` on the management socket brings the App to neither chat.** The adoption rule for a Bot Chat
  (`follow_bot_chat`, `gateway/session_local_migration.py`) runs on the gateway's own session socket only, and its
  settings refresh with it.
- **The plugin as it was before #4450, asked by this probe**: `no call` for both private Conversations and the Team chat
  after the App was added and after it was changed, and for the Team chat after a restart too; the Run's session called
  it every time.
