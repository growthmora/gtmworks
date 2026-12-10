file: `conversation-turns-restart.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, a restart (#1486, split from conversation-turns.test.mjs, #1753): gtmworks restarted mid-Turn finds the session the Engine runs and follows the Turn whole from its start, once, and resumes no idle one; the Engine restarted mid-Turn ends the Turn and the message queued behind it as failed, `restarted`, keeps the message and its Step in the session, and runs the next; a cut turn the Engine runs again on its own is followed to its reply as a Turn of its own; an approval waiting when gtmworks restarted is open in the new process and its answer lets the Step run; one the Engine withdrew meanwhile is never asked and takes no answer, while the one asked after it is (in #1484's requests)
promise; after the Engine's restart a failed first catch-up is asked again and the Engine's run again followed to its reply; a Turn whose start the Engine's ring no longer keeps is begun from its playback, its approval answered; two reads recovering one Conversation at once both find its Turn; a session the Engine refuses to resume is not recovered and no session is made in its place.
runtime: 3 s
also guarded by: conversation-socket.spec.ts (the same Turn on a person's page)
also guarded by, conversation-turns-resume.test.mjs (the sweep as the web server starts)
decision: new (#1486)
decision, split by concern (#1753)
