file: `time-zones.test.mjs`
promise: The nightly time zones workflow reads the code only, names no secret and has no `pull_request_target`; it runs the node and component tests under `TZ` from a matrix of Cairo and a west-of-UTC zone, and is set for the last 30 minutes before midnight there; `beforeMidnight` is the instant before a local day ends, a DST change included, even one at midnight, and `uuid` gives fixed v4-shaped ids.
promise: (#266)
runtime: 0.1 s
also guarded by: sidebar.test.mjs (the day boundary it repeats in each zone)
decision: new (#266)
