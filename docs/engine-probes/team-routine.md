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

#1886 runs the read tool's own read on the same probe: it writes `ag-b…`'s `jobs.json` as the legacy bare list, calls
`routines.listed` and prints `legacy_read` (the job with its schedule, zone, delivery, `enabled`, `state` and next run)
and `legacy_unchanged: true`. The Engine's own `list_jobs` would have saved that file as it read it; the read tool does
not.

A refusal is the route's `HTTPException` (400 or 404), whose `detail` the plugin passes on, cut to 200 characters. The
Engine also logs a refused create with its traceback (`_log.exception`), which the probe's output shows on standard
error; nothing else is written.

What gtmworks does with it:

- The tool sends what Settings sends: a name, a text, a five-field schedule of numbers, the zone when one is named and
  delivery `local`, checked before the Engine is asked (`lib/engine/gtmworks-plugin/routines.py`). Its answer names where
  the result goes: kept with the Routine, read in Settings › Recurring tasks, and in no chat until an Administrator turns
  on "Send the result to the team chat". With `to_team_chat` (#1547) it sends `bot-chat` instead, below.
- The main Agent's read-team tool (`gtmworks_read_team`, #1886) reads every Agent of the team and each profile's jobs through
  the Engine's own repair-free read, `web_server_cron._cron_profile_home` and `_cron_store_scope` around
  `cron.jobs._peek_jobs_unlocked()`, normalised by its own `_normalize_job_record`. It does not call `list_jobs`, which
  saves a legacy bare-list `jobs.json` as it reads it: this probe writes that legacy store and finds it byte-for-byte
  unchanged, and its job read.
- At each Engine pin bump, run this probe again: it is the check that `_create_cron_job_sync` and `CronJobCreate` are
  still where the plugin imports them, and still keep a job on the profile they are named.

## Sent to the team chat (#1547)

Measured on 2026-12-07 on the same image, with gtmworks's plugin and the install's managed configuration mounted as an
install mounts them. Run it again with `sh docs/engine-probes/team-routine/chat.sh` (about two minutes): it makes a main
Agent's profile and an Agent's with no team chat, marks an Administrator's session on the main Agent, and has the main
Agent's Run call `gtmworks_add_routine` with `to_team_chat: true`, then runs the Routine once.

The Engine delivers a job's result into a Bot Chat only when the profile has one (`cron/scheduler_delivery.py`
`_deliver_to_bot_chat`: "no canonical Bot Chat" otherwise), so the tool first opens the Agent's team chat with the same
two Engine calls `lib/engine/bot-chat.mjs` `openBotChat` makes when Settings' switch is turned on
(`lib/engine/gtmworks-plugin/teamchat.py`): `profiles.configure {name, ui_meta: {"hermes-bots": {title}}}` on the
management listener's socket (`/api/ws`, its key `HERMES_DASHBOARD_SESSION_TOKEN`), then `profiles.list`'s
`canonical_session`, else `POST /p/<profile>/api/sessions {title: "Bot Chat"}` on the Run API (its key `API_SERVER_KEY`),
each on the address `scripts/engine-listener-address.sh` gives the listeners. The tool runs inside the gateway that serves
the Run API, and its own call to that API is answered: the Run completed in about half a second.

| Step | Answer |
| --- | --- |
| T1 the tool's answer | success, `delivered_to: bot-chat`, the note naming the Agent's team chat |
| T2 the job on the Agent's profile | `deliver: bot-chat`, its schedule `0 10 * * 2` and zone `Africa/Cairo` kept |
| T3 the Agent's team chat | none before; its `Bot Chat` session (`local-…`) after |
| T4 gtmworks's `readRoutines`, what Settings › Recurring tasks draws | `toTeamChat: true`: the switch reads on |
| T5 a run of the Routine (`POST …/trigger`) | its result is a turn in the team chat: `[Cronjob "Reels ideas" output — …]` |

A team chat that cannot be opened (a listener that does not answer, a refusal) leaves the job made with `local`, and the
answer says the result stays with the task (`tests/plugin-agent-routine.test.mjs`). At each Engine pin bump, run this probe
again with the one above it.

The read of one profile's chat a page opens with (`GET /bot-chat`, #4510) leans on `SessionDB.get_session_by_title` (a chat is
its exact title), `hermes_state_sessions.INTERNAL_LISTING_SOURCES`, and `profile.yaml`'s `ui_meta['hermes-bots'].title`,
read through `hermes_yaml`, as `profiles.list` and `profiles.configure` use them (tui_gateway/methods_profiles.py). `./ci.sh
plugin-before` runs it on the pinned Engine.
