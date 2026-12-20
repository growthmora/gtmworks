file: `clock-ahead.test.mjs`
promise: The nightly clock-ahead workflow runs the node and component tests with the runner's own clock set 3 days ahead after the install (`scripts/clock-ahead.sh`, its time sync stopped), checks it once set and after the tests against the real time the uptime keeps, and puts it back; its tests' job reads the code only and names no secret, and only `main`'s red run files one finding of `area:tests` through `scripts/finding.mjs file`, under the same title every night, whose brief names each failing test and is a complete fault.
promise: (#3773)
runtime: 0.2 s
also guarded by: none
decision: new (#3773)
