file: `hermes-standing-permissions.test.mjs`
promise: An Agent's standing permissions are its own profile's `command_allowlist`: an empty or missing list is none, a list of two reads both, a malformed one is failed; a revoke writes the list back without that one entry and reads it back, an entry already gone writes nothing, and a stale or unreachable Engine is a state.
promise: (#166)
runtime: 0.3 s
also guarded by: standing-permissions.test.mjs (the service)
also guarded by; standing-permissions.spec.ts (the page)
decision: new
decision; the contract's always answer and the entries it kept left with the Conversation's Run (#1916)
