file: `test-ports.test.mjs`
promise: Every test's server, a node test's or a browser spec's, takes the port the OS hands it — a listener on 0, then the port read back from the server — and a process told its port before it starts is given an address of the test process's own, while a port picked from a fixed number, a number range with a random part, or another port plus a number turns the guard red (#2150, #2475).
runtime: 0.1 s
also guarded by: —
decision: new
