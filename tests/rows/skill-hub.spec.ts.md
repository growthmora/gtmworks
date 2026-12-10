file: `skill-hub.spec.ts`
promise: The Skills screen's hub (#1259): an Administrator searches, reads a Skill and its install check before installing it, installs it for every Agent, sees and takes its update and removes it, each one Activity log row; a Skill the check blocks offers no install; a Manager is offered no hub and the route refuses them.
runtime: —
also guarded by: skill-hub.test.mjs (the driver and the service)
decision: new

## Cases

| `skill-hub.spec.ts` "an Administrator reads a hub Skill before installing it for every Agent, takes its update and removes it, each logged" | stays | A journey across the page, the route, the fake Engine's hub and the database: only the whole app shows the Skill's text and check before anything is installed, the main Agent's profile reading the Company's hub Skill, the update the Engine holds after it is taken, and the log rows written as the signed-in Administrator. The Arabic pictures come with it. |
| `skill-hub.spec.ts` "a Manager is offered no hub, and its route refuses them" | stays | A Role's path through the server: the page offers no hub and the route table's owner entry refuses the read and the install, before the Engine is asked. |
