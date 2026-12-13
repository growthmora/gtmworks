file: `engines-busy.test.mjs`
promise: The updater's busy question before an automatic update (#2119, #3096): each Engine's own live answer (its gateway's `active-work`, from the same gateway before and after) decides, so a live idle answer outweighs a stale saved count and live work, a delegation included, holds even with a saved count of none; a missing, malformed or mismatched live answer is not proof of idle, a stopped Engine holds nothing, and the disagreements are noted. With no live answer (an updater from before #3096) only an Engine whose `GET /health/detailed` reports `gateway_busy` or `active_agents` is named. Nothing but names, kinds and counts is printed, never a key or what the work is.
runtime: 6.4 s
also guarded by: —
decision: new (#2119)
decision, extended (#3096)
decision, extended (#3116)
