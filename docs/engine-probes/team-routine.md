# A Routine the main Agent puts on another Agent (#1352)

Measured on 2026-12-04 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, with gtmworks's plugin mounted where an install mounts it. Run it again
with `sh docs/engine-probes/team-routine/run.sh` (about ten seconds once the image is here; `ENGINE_IMAGE=` names a
mirror of the same digest). It makes a main Agent's profile and another Agent's in a throwaway home, calls the plugin's
`routines.create` for the other one and reads each profile's jobs through the Engine's own cron store.

Hermes's own `cronjob` tool acts on the caller's profile only (`tools/cronjob_tools.py`), so the main Agent's Run cannot
schedule work on another profile with it. The plugin's routine tool (`gtmworks_add_routine`) calls the Engine's own create
path for a named profile instead: `hermes_cli.web_server_cron._create_cron_job_sync(CronJobCreate(...), profile)`, the
function `POST /api/cron/jobs?profile=` runs (`hermes_cli/web_routers/cron.py` 750), which Settings › Recurring tasks
calls to add a task (`lib/engine/routines.mjs` `createRoutine`). It scopes the Engine's home and cron store to that
profile for the call (`_cron_store_scope`) and leaves every other profile's store as it is.

| Step | Answer |
| --- | --- |
| Create "Weekly marketing report" on `ag-b…`, `0 9 * * 4`, zone `Africa/Cairo`, deliver `local` | made: a 12-character id, `profile: ag-b…`, `state: scheduled`, `enabled: true`, the expression kept, a `next_run_at` |
| List the main Agent's profile, then `ag-b…` | `[]`, then `["Weekly marketing report"]` |
| A schedule out of range, `61 9 * * 4` | refused, `Invalid cron expression '61 9 * * 4': [61 9 * * 4] is not acceptable, out of range` |
| A zone that is no IANA key, `Not/AZone` | refused, `Unknown timezone 'Not/AZone'. Use an IANA key from …` |
| A profile the Engine does not have | refused, `Profile 'ag-d…' does not exist.` |
| Each profile's jobs after the refusals | the main Agent's 0, `ag-b…`'s 1: a refusal makes nothing |

A refusal is the route's `HTTPException` (400 or 404), whose `detail` the plugin passes on, cut to 200 characters. The
Engine also logs a refused create with its traceback (`_log.exception`), which the probe's output shows on standard
error; nothing else is written.

What gtmworks does with it:

- The tool sends what Settings sends: a name, a text, a five-field schedule of numbers, the zone when one is named and
  delivery `local`, checked before the Engine is asked (`lib/engine/gtmworks-plugin/routines.py`). Its answer names where
  the result goes: kept with the Routine, read in Settings › Recurring tasks, and in no chat until an Administrator turns
  on "Send the result to the team chat".
- At each Engine pin bump, run this probe again: it is the check that `_create_cron_job_sync` and `CronJobCreate` are
  still where the plugin imports them, and still keep a job on the profile they are named.
