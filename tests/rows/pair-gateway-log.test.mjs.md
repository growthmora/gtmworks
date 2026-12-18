file: `pair-gateway-log.test.mjs`
promise: The pair proof's read of the gateway's log while its probes run is filtered in the gateway's container (`scripts/pair-routing.mjs` readGatewayLog, #3687): on a 200,000-line log, a probe-cadence timer is held over 100 ms by the whole log's parse and not at all by the read for one id, which finds the same lines; a filtered read that matches nothing is empty, and a log that cannot be read throws.
runtime: 2.0 s
also guarded by: `./ci.sh install pair-handoff`
decision: new
