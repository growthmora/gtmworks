file: `test-ports.test.mjs`
promise: Every node test's server takes the port the OS hands it — a listener on 0, then the port read back from the server — and a process told its port before it starts asks the OS for one, while a port picked from a fixed number, a number range with a random part, or another port plus a number turns the guard red (#2150, #2475).
promise; `ownAddress` (`tests/lane.mjs`) gives each test process a loopback address of its own on a port the OS hands to nobody, for a program told its address before it starts (#5627).
runtime: 0.1 s
also guarded by: —
decision: new
