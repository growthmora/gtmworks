file: `engine-ops.spec.ts`
promise: Settings › Engine logs and system (#3707 closing slice): the install owner's Administrator reads the Engine's own log files filtered by level, runs its doctor, security audit and prompt-size checks, reads its host stats and configured read-only hooks, and opens the raw Engine dashboard from the section; an Engine that does not answer says so, a Manager is offered no section, and the route refuses their read and action.
promise: With DELIVERY_SHOTS=1 a test defined only then writes the delivery screenshots of Settings › Engine logs and system for the install owner's Administrator at 1440 and 390, dark.
runtime: 5 s
also guarded by: engine-ops.test.mjs (the Engine's log, stats, hook and action reads, no browser)
also guarded by, route-permissions.test.mjs (the install owner's route)
decision: new (#3707)

## Cases

| `engine-ops.spec.ts` "the install owner reads the Engine's logs, runs its checks, reads its system and hooks, and opens its dashboard" | stays | Added with #3707. Only a browser shows the section reading the Engine's own logs file by file and by level, each diagnostic action's output, host stats and hooks in words, the disabled training switch, the dashboard link, and a failed check saying so. |
| `engine-ops.spec.ts` "a Manager is offered no Engine logs and system section and the route refuses their read and their action" | stays | Added with #3707. Only a browser shows a Manager's Settings falling back with no Engine section, and the route refusing their read and action before the Engine is asked. |
