file: `plugin-read-team.test.mjs`
promise: #1886: the main Agent's read-team tool, on real profile folders with stand-ins for the Engine's own modules (each named profile's jobs read through the Engine's repair-free `_peek_jobs_unlocked` and its own `_normalize_job_record`; the stand-in for the repairing `list_jobs` writes, so a regression changes the file).
promise: It answers the main Agent first, then every named Agent with its profile and speciality, an unnamed profile left out, and the Routines on each profile — the main Agent's own under it — with schedule, zone, delivery, `on` and the Engine's own state (`scheduled`, `paused`, `completed`, `error`, so a finished one-shot is never reported as paused) and the next run (none when off)
promise; an Agent with no Routine answers none, and a legacy bare-list `jobs.json` is read too.
promise: Outside an Administrator's marked session, or with a mark for App sign-ins alone, it refuses with its reason and reads nothing, and every profile and its jobs is byte-for-byte the same after a call, the legacy store included; the repairing `list_jobs` path is never called.
promise: The prompt section and the tool's description name it and say to read the team before making an Agent, a Routine or a Card for one, to use an Agent that already does the job, and that a Card the person asked for never waits on a refused read; it is registered on the main Agent's profile alone.
runtime: 0.5 s
also guarded by: scripts/check-install-main-agent.mjs (the tool called on the pinned Engine, in the install proof's agents area)
also guarded by; docs/engine-probes/team-routine.md (`sh docs/engine-probes/team-routine/run.sh` reads a legacy bare-list store on the pinned image and finds it unchanged)
decision: new
