file: `spec-engine-records.ts`
promise: Browser helper, no tests of its own: a spec that drives library code in its own process (a Run's start and close, with the fake of the contract answering for the Engine) points the Engine handle's service-role client at its lane's database, where the seeded Companies' Engine records are (#782).
runtime: —
also guarded by: every spec that imports it
decision: new
