file: `engine-records.mjs`
promise: Helper, no tests of its own: the Engine record as the server reads it (#782)
promise, a small PostgREST of its own that answers `companies.engine_id` and `company_engines` with the key encrypted as the install encrypts it, so a node test gives a Company its Engine the way the Engine handle reads it; and a fake Engine on a loopback address of its own with its management listener on 9119, where the transport finds it.
runtime: —
also guarded by: every test that reaches an Engine through the handle
decision: new
