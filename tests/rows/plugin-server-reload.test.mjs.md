file: `plugin-server-reload.test.mjs`
promise: #2253: an App added, removed or changed reaches an Agent's open Conversations because the plugin reloads the profile's MCP servers at a turn boundary, as the Engine's own `reload.mcp` does.
promise: Over the plugin's own Python with stand-ins for the Engine's modules: a server asked for that is live is stopped first, every enabled entry is connected from disk by the Engine's own reconcile, tool availability is probed again, and the Engine's own `_mcp_reload_refresh_cached_agents` refreshes the profile's cached sessions; a server asked for that is not live in this process (an App just added) asks no stop but is connected and refreshed.
runtime: 0.1 s
also guarded by: docs/engine-probes/app-reload/run.sh (the same on the pinned Engine, an open Conversation's next turn calling the added App, and Remove then Add under one name running the new arguments)
decision: new
