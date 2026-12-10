file: `hermes-agent-instructions.test.mjs`
promise: An Agent's instructions read the text outside gtmworks's section, with the section's size and the size the Engine loads (`context_file_max_chars` when positive, else 20,000)
promise; a save replaces only the text outside the section and keeps it as it stands; the section the worker writes between the page load and the save is kept (the lost update)
promise; text that with the section is over the size is refused and writes nothing; a missing profile, a refused Engine and a failed one are states, never a throw.
promise: (#176)
runtime: 0.2 s
also guarded by: agent-instructions.test.mjs (the service)
also guarded by; agent-instructions.spec.ts (the page)
decision: new
