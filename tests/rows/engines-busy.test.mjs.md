file: `engines-busy.test.mjs`
promise: The updater's busy question before an automatic update (#2119): each Engine's own `GET /health/detailed` is asked with its key, only an Engine reporting `gateway_busy` or `active_agents` is named, and an idle or unreachable Engine is passed over; nothing but the Engine's name and count is printed, never its key.
runtime: 6.4 s
also guarded by: —
decision: new (#2119)
