# Does a command server saved again with a new key reach a running Agent? (#1108)

**Not by itself: only after a gateway restart. With gtmworks's plugin asked, from the Agent's next Run.** Measured on
2026-11-30 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`, gtmworks's plugin
mounted and enabled as an install holds it, and this folder's `server.py` as the command server.

Run it again with `sh docs/engine-probes/server-restart/run.sh` (about three minutes): it stands up the throwaway Engine
of `docs/engine-probes/engine-stack/`, runs `server-restart/probe.mjs`, prints the lines below and removes everything it
made. An answer other than the recorded one exits non-zero.

# 1. What the Engine answered

Profile `alpha` holds the server `proof` (`python3 /opt/probe/server.py`) with `env: {PROBE_KEY: ${PROBE_<generation>}}`,
saved the way gtmworks saves a replaced key (`lib/engine/apps.mjs`, `saveCommandServer`): the new value under a new name,
the entry removed and added again with the new reference, turned on, the old value removed. The tool `prove` answers the
sha256 of the value the server started with and its process id.

| Step | Answer |
| --- | --- |
| The Engine restarted with the first value, then a Run calls `prove` | the first value's hash |
| The entry saved again with a second value; nothing else asked; a new Run calls `prove` | **still the first value's hash, from the same server process**: the Engine's reconcile (`gateway/run_profile_reconcile.py`, `_mcp_config_reconciler`; `tools/mcp_tool_discovery.py`, `reconcile_mcp_servers_with_config`) compares server names only, so a server of the same name is never reconnected |
| `POST /api/plugins/gtmworks/server-restarts?profile=alpha {server: proof}` | 200 `{ok: true, server: "proof", asked: <time>}` |
| The next Run calls `prove` | **the second value's hash, from a new server process**; no gateway restart |
| A Run held 8 s inside a call of `prove`; meanwhile the entry is saved with a third value and the restart asked, and another Run calls `prove` | the other Run reads the second value: no restart while a Run of the profile is in progress. The held call ends with its own answer and its Run `completed` |
| The next Run once neither is in progress | the third value's hash |
| A Run stopped 3 s in (`POST …/runs/<id>/stop`, it ends `cancelled`); then a fourth value saved and the restart asked; the next Run calls `prove` | the fourth value's hash: a Run that ends with no reply does not hold the restart back |

# 2. Why, and what the plugin does

- **Where a key is rendered.** A stdio server's `env` references are rendered from the profile's own secrets when the
  server starts (`tools/mcp_tool_config.py`); a live server keeps the process environment it started with.
- **The Engine's own reload.** `/reload-mcp` (`gateway/run_turn.py`, `_execute_mcp_reload`) tears down every server of
  the profile, whatever any Run is calling, and is a chat command; the Desktop's `reload.mcp` on the gateway's socket
  (`gateway/session_ancillary.py`) runs the same name-only reconcile. Neither is reachable from gtmworks, whose way into
  the Engine is its two listeners (ADR 0018); the gateway's own socket is local to the Engine's container
  (`team-chat-viewer.md`, question 4).
- **The plugin's restart** (`lib/engine/gtmworks-plugin/servers.py`). Its route keeps the request in the profile's own
  plugin data. The plugin counts each profile's turns in the process that runs them: `pre_llm_call` at a turn's start
  (`agent/turn_context.py`) and `on_session_end` at its end, which the Engine fires after every turn, a stopped or failed
  one included (`agent/turn_finalizer.py`; `post_llm_call` is not used, since it fires only for a turn that ends with a
  reply). At the start of a turn no other turn of that profile overlaps, or at the end of the profile's last turn in
  progress (started there and not waited for, so the reply is not held up; a turn that starts meanwhile waits for it
  before calling any tool), it stops only the asked servers that are live in that process
  (`tools/mcp_tool_lifecycle.py`, `shutdown_mcp_servers(scope, names)`, which also clears their connect cooldown) and
  connects every enabled entry again with the Engine's own reconcile, from a thread of its own inside the profile's
  runtime scope (`gateway/run.py`, `_profile_runtime_scope`), as the Engine's housekeeping does; it then refreshes the
  profile's open sessions, each kind with the Engine's refresh of its own (#2253, #4450, `app-reload.md`). An MCP tool finds its
  server by name at each call (`tools/mcp_tool_handlers.py`), so the turn that started calls the new one.
- **Which process acts.** A process that ran a turn reloads what was asked; one that holds no live server of the name
  connects it from its entry, and one that started after the request already did. The management (dashboard) process runs
  the private Conversations' turns, so it holds servers of its own and reloads them the same way (#4450). A session runs one turn at a time, so a new turn of a session ends an earlier one of it
  still counted, and a turn whose end was never told stops counting after two hours.
- **What it leans on.** The hooks are the documented plugin contract (`hermes_cli/plugins.py`, `VALID_HOOKS`); the
  reload uses Engine internals (`tools.mcp_tool_common._core`, `tools.mcp_tool_lifecycle`, `gateway.run`,
  `gateway.session_authorities`, and for the open sessions the refreshes `app-reload.md` names), so each bump of the Engine pin runs this probe and `app-reload/` again.
