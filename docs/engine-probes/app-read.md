# Can gtmworks call a read tool of a connected App with no model? (#4198)

**Yes: through a route gtmworks's plugin adds to the gateway's own listener, which calls `ctx.call_mcp` in the process
that holds the App's connection. No Run, no session, no change to Hermes.** Measured on 2026-12-23 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with this folder's `plugin/` mounted as a bundled plugin and `server.py`
as the App.

Run it again with `sh docs/engine-probes/app-read/run.sh` (two to three minutes): it stands up the throwaway Engine of
`docs/engine-probes/engine-stack/`, prints the lines below and removes everything it made. An answer other than the
recorded one exits non-zero.

# 1. What the Engine answered

Profiles `alpha` and `beta` each have the App `standin`, started with the profile's own name. `alpha` also has `other`,
which `plugins.entries.appread.mcp_allowlist` does not name. Nothing ran in either profile before the calls.

| Call | Answer |
| --- | --- |
| `whose` of `standin`, for `alpha` and for `beta` | each profile's own App answers: `{"owner": "alpha"}`, `{"owner": "beta"}` |
| `whose` of `other` | `PermissionError`: the server is not on the allowlist |
| `write` of `standin`, a tool that says it changes things | **it runs**: the allowlist names servers, not tools |
| `big`, 70 000 characters | cut, a text and no longer JSON, with `truncated: true` |
| `broken`, whose answer is an error | `{ok: false, error: "broken said no"}` |
| The Run API's address with a wrong key, and with none | 401 |
| The same tool handler called in the management process | `MCP server 'standin' is not connected` |
| Sessions in `alpha` afterwards | none |

An App just added answered after 121 s, with no Run made: until the gateway's own pass connects it, a call answers "not
connected".

# 2. The route

- `ctx.register_platform_handler("api_server", factory)` (`hermes_cli/plugins.py`) hands the factory the Run API's own
  `web.Application` before its router is frozen (`gateway/platforms/api_server.py`, `_wire_plugin_handlers`).
- The path carries no `/p/<profile>/`: the Engine's own catch-all under that prefix is registered first and would win. The
  profile is named in the body, and the handler enters its scope with the Engine's own
  (`gateway/run.py`: this probe's plugin the async `_async_profile_runtime_scope`, gtmworks's `_profile_runtime_scope`).
- Auth is the Engine's: the handler calls the adapter's `_check_auth`, the check every route of the listener makes.
- `call_mcp` blocks, so it runs on a worker thread, which keeps the profile's scope.
- The gateway connects each served profile's Apps at its start and on its own reconcile pass, a Run or not.

# 3. What was not used

- **The plugin's routes on the management listener** (`dashboard/plugin_api.py`): that process connects no App.
- **A plugin slash command** (`hermes_cli/gateway_plugin_commands.py`, `slash.exec`): it runs in the gateway too, but needs
  a session to run in, and any person who may type in a Conversation could type it.

# 4. gtmworks's own plugin on it

The same run mounts `lib/engine/gtmworks-plugin` with `meta-ads` on its allowlist, and gives `alpha` a stand-in of Meta's
server (`meta.py`, the shapes read live on 2026-12-23, on #4198). `beta` has no such App.

| Call | Answer |
| --- | --- |
| `POST /gtmworks/ad-accounts` | the 30 accounts of both pages, none picked |
| `POST /gtmworks/ad-spend` before any is picked | `{"state": "pick"}` |
| after two are picked | `1234.56` EGP for the period and for the one before it |
| asked again | the same reading, and the App is not called |
| for `beta` | `{"state": "no_app"}` |
| with no key | 401 |

The stand-in's `next_actions` names a tool that changes ads. It was never called.

# 5. What it asks of gtmworks

- The list of tools that may be called is gtmworks's own code (`app_reads.py`), checked before `call_mcp`.
- A result marked `truncated` is a failed read, never a partial figure.
- The route leans on two private names of the Engine (`_check_auth`, `_profile_runtime_scope`): each bump of the pin
  runs this probe again.
- A plugin's route factories are wired by their qualified name: a second module's needs a name of its own
  ([routine-look](routine-look.md), section 2).
