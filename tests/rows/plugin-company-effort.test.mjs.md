file: `plugin-company-effort.test.mjs`
promise: The plugin's make path writes the Company default thinking level carried in the Owner mark into a new Agent's own `agent.reasoning_effort` setting (#3986), never the main Agent's own override.
promise: The marks store keeps and validates the mark's Company default level, and an unknown value reads as none.
runtime: 0.2 s
also guarded by: made-agents.test.mjs (gtmworks carries the default to the mark and the new profile)
decision: new (#3986)
