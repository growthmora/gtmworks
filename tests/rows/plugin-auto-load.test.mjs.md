file: `plugin-auto-load.test.mjs`
promise: #1884: a Routine's run is given the Skills every session auto-loads, the Company knowledge and the Business lines, which the pinned Engine leaves out of a `cron` session whose job has no workdir.
promise: The plugin, imported with stand-ins for the Engine's builder of the auto-loaded blocks, its cron jobs and profiles, and a copy of its section renderer with its limits (4000 characters a section, 8000 together, by id): on the main Agent and another Agent a Routine's run holds each block once, built for the session's own profile home, after the rules, which stay; a Run API, board worker or Team chat turn and channel session gets none from the plugin; a job whose workdir the Engine takes (read from the session id or the run's own execution) gets none, and one whose workdir is gone gets them; blocks too long for the room the rules leave are named, to be read with `skill_view`, and the rules stay.
runtime: 0.2 s
also guarded by: scripts/check-install-profiles.mjs verify (a Routine made before the knowledge, run on the pinned Engine, holds both blocks once, as a Conversation does)
decision: new
