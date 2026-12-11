file: `team-chat-stops.test.mjs`
promise: Who stopped a Team chat Turn (#2082, ADR 0041 item 7) is joined to the Engine's own line for the stopped Turn by the moment of the stop: each line takes the nearest stop within a minute and a half, each stop names one line, and a line with no stop near it, or a stop with no time or name, names nothing.
runtime: 0.1 s
decision: new (#2082)
