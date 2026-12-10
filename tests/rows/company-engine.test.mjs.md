file: `company-engine.test.mjs`
promise: One module answers the Engine of a Company from its Engine record, nothing outside it reads the install Engine's address or key to call one, and a Company with no record, or one this install cannot decrypt, gets one named state, never an exception (#379, #380).
runtime: 0.7 s
also guarded by: company-engine.test.mjs (the source scan and the pin)
also guarded by, engine-record.test.mjs (the record and its encryption)
also guarded by, agent-memory.test.mjs (a call for a Company against the fake Hermes)
decision: keep
decision, extended
