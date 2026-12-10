file: `hermes-address.test.mjs`
promise: Public Hermes addresses need HTTPS; plain HTTP only within loopback, private and tailnet.
runtime: 0.2 s
also guarded by: bundled-hermes.test.mjs (the bundled Engine's own address is allowed)
also guarded by; since #342 removed `hermes-connections.spec.ts`
also guarded by, no other test guards the HTTPS rule
decision: keep
