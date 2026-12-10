file: `agent-name.test.mjs`
promise: An Agent's rename (#1569): the name trimmed, 1 to 64 characters and nothing like a secret; a Manager's rename writes the profile's name to show through the plugin's route, keeps its id and then renames the Agent in the database; an empty, long, secret-like or taken name, a person below Manager and an Agent on the Company's shared profile are refused before the Engine is written; a name another Company's profile shows on a shared Engine is free, the database alone saying what this Company has; a database that fails after the Engine was written gives the Engine its old name back, and an Engine that fails is that state.
promise: Two renames of one Company run one after the other, so the Engine and the database end on one name; an Engine answer lost after the write is asked again; an Engine that never answers gets its old name back, and a give-back left unanswered is said as unsettled, not as the refusal.
promise: The database's rename is the server's (service_role)
promise, naming the person; a rename whose answer is lost is read back, kept as done when the database holds it and unsettled, the Engine left as it is, when the read gets no answer.
runtime: 0.3 s
also guarded by: agent-rename.spec.ts (the page and the route)
also guarded by; plugin-agent-rename.test.mjs (the plugin)
decision: new
