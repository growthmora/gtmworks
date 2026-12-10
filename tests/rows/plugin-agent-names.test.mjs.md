file: `plugin-agent-names.test.mjs`
promise: #1134 (spec #1124): the settings tool finds an Agent by the name people call it, and names are not unique in the Engine.
promise: Two `ag-` profiles called Writer are refused with "Several Agents are called Writer..." rather than the first being changed silently; and a mark whose Company Provider list could not be read refuses a model or Fallback model with "The Company's Providers could not be read just now.
promise: Try again." The plugin's Python is imported with a stand-in `hermes_cli.profiles`, so no Engine is needed.
runtime: 0.1 s
also guarded by: —
decision: new
