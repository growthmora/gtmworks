file: `components/routine-run.test.tsx`
promise: A Routine's last result offers "Open the run" when the Engine holds the run as a session, naming that session's address, and offers none for a run the Engine keeps no session for; the run's page says Running… with its steps so far, reads again after five seconds and then shows the final text it ended with, its steps drawn by the Conversation's own list ("Used N tools", each step's name and preview, Done and Failed as a reply draws them, a failed step's error)
promise, a run that stayed silent says so, and a run whose session does not hold its prompt says it is unavailable (#1825).
promise: A running run's steps are seen as they come and fold when it ends, the reader's place held (#5811).
promise: The earlier runs go on past the first ten when asked, a read that fails keeps what is listed, and the last run there is says so.
runtime: 2 s
also guarded by: settings-routines.spec.ts (the page and its API on the app)
also guarded by, agent-routines.test.mjs (the reads)
decision: new (#1825)
