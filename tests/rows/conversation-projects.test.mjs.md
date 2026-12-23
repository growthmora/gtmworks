file: `conversation-projects.test.mjs`
promise: The socket holder's projects (lib/engine/turns.mjs, #1497) on the Hermes wire fake, as section 7 of docs/engine-probes/conversation-socket.md recorded the pinned Engine: a folder of the Agent's work folder becomes the Engine's project named after it with the first free colour; a taken folder is not made again; a folder outside the Agent's own folder is neither made nor read, nor opened; rename, colour, active, hide and delete act on the Engine's own project; a Conversation started in a project works in its folder and the project lists it; "Generate idea" asks the Agent's own model once; an Engine that does not answer reads as unreachable.
promise, an Agent's sessions are grouped by the Engine only when it has a project shown (#4309).
runtime: 1 s
also guarded by: projects.spec.ts (the same through the browser)
decision: new (#1497)
decision, extended (#4309)
