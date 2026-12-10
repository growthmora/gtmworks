file: `sandbox-exit.test.mjs`
promise: A Company's work sandbox reaches the internet through its one exit (#394): the exit refuses private, shared, link-local, loopback, cloud metadata and reserved addresses by the address a name resolves to (IPv4 written as IPv6, tunnels and translation prefixes included)
promise, refuses every port but HTTP's and HTTPS's and a tunnel that is not TLS, answers its own refusals, and runs from the sandbox image on the work network and its own outbound network, which no other service joins.
runtime: 0.5 s
also guarded by: install job
decision: keep
