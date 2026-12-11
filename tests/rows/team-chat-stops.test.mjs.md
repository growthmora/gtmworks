file: `team-chat-stops.test.mjs`
promise: Who stopped a Team chat Turn (#2082, ADR 0041 item 7) is joined to the Engine's own line for the stopped Turn by the moment of the stop: each line takes the nearest stop within a minute and a half, each stop names one line, and a line with no stop near it, or a stop with no time or name, names nothing.
promise: The pairs are taken nearest first, so a line no stop was kept for never takes the name of the stop beside it that belongs to the next line.
promise: A page with earlier or later lines unread names no stop near its edge, as the nearer line of that stop may be on the page not read (#2725).
promise: A stop equally near two lines names neither (#2745).
runtime: 0.1 s
decision: new (#2082)
decision, extended (#2725)
decision, extended (#2745)
