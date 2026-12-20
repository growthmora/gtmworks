file: `pair-driver.test.mjs`
promise: The pair proof's browser and probes run in a driver process (`scripts/pair-driver.mjs`, #3755) that the proof drives over one socket: its probes keep the proof's cadence and every sample lands on the proof's own clock, a real browser runs in it and is driven from the proof, and it answers its own secret path alone.
promise: A driver on the install's own machine is no separation: its placement is inconclusive (#3755).
runtime: 3 s
also guarded by: `./ci.sh install pair-handoff`
decision: new
