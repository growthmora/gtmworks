file: `agents-answering.test.mjs`
promise: Whether the Agents can answer, from the Engine's own reads (#2705): every Agent on a working account answers on its own model; an account that hit its limit stops the Agents on it until its reset, said from the pool alone when the Engine names no reset, stopped Agents first; a second account of the same kind that still works keeps them answering; an account switched off or removed stops them and says which; Agents on their Fallback model on a working account answer "for now"; an account whose state could not be read is "not sure", never answering or stopped; an Agent with no model yet is stopped for want of one once the accounts are read, and not sure before.
runtime: 0.1 s
also guarded by: components/settings-providers-status.test.tsx (the status part)
also guarded by; providers-answering.spec.ts (the states on the app)
decision: new
