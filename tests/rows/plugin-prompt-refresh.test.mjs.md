file: `plugin-prompt-refresh.test.mjs`
promise: #1923: a Company knowledge save reaches the Conversations already open through gtmworks's plugin route, which records the Engine's own profile-wide refresh epoch.
promise: Over the plugin's own Python with a stand-in profile list and state.db store (the Engine's own SQL on SQLite): one profile-wide epoch in each Agent profile (`co-…`, `ag-…`) that has a state.db, never a session's key, none in the default profile or the shared space, each store given back; a profile whose store fails does not keep the others from theirs and the request fails naming it; a body naming a session or anything else refused.
promise: Over the Hermes wire fake through the driver: the profiles reached read back, an Engine whose plugin lacks the route missing, a wrong key refused, a named session 422, a failure failed.
runtime: 0.3 s
also guarded by: docs/engine-probes/prompt-refresh/probe.mjs (the same on the pinned Engine, with both Agents' stored prompts read before and after)
decision: new
