file: `routine-options.test.mjs`
promise: A Routine's run options, one-time runs and blueprints go through the pinned Engine's own routes (#3707, the Routines slice): each option is the job's own field, written and read back, one the Engine did not keep is not kept; a one-time run is the moment in UTC and runs once; the channels offered are the Engine's connected platforms only; a blueprint makes a Routine on the Agent's own profile at the person's wall time, and a refused slot says why
promise; on the server a change is checked as the reader, against the Agent's own tools, channels and Routines, and logged once with the parts that changed; a blueprint is checked before the Engine is read and sent to the team chat when asked.
runtime: 1 s
also guarded by: routine-options.spec.ts (the forms in the browser)
also guarded by, supabase/tests/agent_routines.sql
decision: new (#3707)
