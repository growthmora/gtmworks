# Does the pinned Engine archive an Agent's stale sessions by itself, and from what setting? (#1470)

**Yes, by two keys of the profile's own config, and with the same archived mark a Conversation's Archive writes.** With
`sessions.auto_archive` on, the Engine gives every session of that profile idle for `sessions.auto_archive_days` its
archived mark, at its start and on its housekeeping tick, at most once per `sessions.min_interval_hours` (24 by
default). Pinned sessions are left. The restore is a Conversation's own and clears it. gtmworks writes the two keys and
runs no archiving job of its own.

Measured on 2026-12-04 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified. It ran on the throwaway Engine of `engine-stack/`, with its fake
model, on a network with no route out. Nothing of production was touched.

Run it again with `sh docs/engine-probes/session-auto-archive/run.sh` (about ten minutes; the probe restarts the Engine
three times). It writes the setting with gtmworks's own `writeConfig` (`lib/engine/config.mjs`), reads the marks with
`readSessionList`, the read the Conversation lists use, and restores with `markSession` (`lib/engine/sessions.mjs`).

## What the source says

The names were read in the pinned image first:

| Where | What |
| --- | --- |
| `hermes_cli/config_defaults.py` 2256-2282 | `sessions.auto_archive` (default `false`): "Auto-archive (soft-hide, never delete) sessions with no activity for auto_archive_days, once per min_interval_hours. Pinned sessions are exempt." `sessions.auto_archive_days` (default `3`). `sessions.min_interval_hours` (default `24`). |
| `GET /api/config/schema` | `sessions.auto_archive` boolean and `sessions.auto_archive_days` number, category `sessions` (`tests/engine-schema.json`). |
| `gateway/run.py` `_housekeeping_state_db_maintenance`, `gateway/run_runtime_init.py` `_init_session_db` | The gateway (`hermes gateway run`, the command the template starts) runs the sweep for each served profile, under that profile's own config, at its start and on its "state.db maintenance tick". |
| `hermes_state_maintenance.py` `archive_stale_sessions` | A session not archived, not pinned and not the hidden Bot Chat, whose last activity (the freshest of its last activity, its latest message and its start) is older than now minus the days, is archived. The days are any number of zero or more (`float`); a negative number archives nothing. |
| `hermes_state_sessions.py` `_auto_archive_lineage` | It sets `archived = 1` and notes `auto_archived = 1` beside it. `set_session_archived`, the route a Conversation's Archive and restore take, clears that note. The Engine's own resume of a session drops the sweep's mark (never a person's); gtmworks clears the mark itself when someone writes in an archived Conversation (#881). |

`sessions.auto_prune` and `/autoprune` are another sweep: they **delete** ended sessions after `sessions.retention_days`.
They are not this setting, and gtmworks does not draw them.

## What the Engine did

| Step | Answer |
| --- | --- |
| Write `{sessions:{auto_archive:true, auto_archive_days:<5 min in days>}}` to profile `alpha` | taken in one config body, and read back as the profile's saved values |
| Two sessions idle past the limit (one on `alpha`, one on `beta`, which leaves it off), then a fresh one on `alpha` | none archived before a sweep |
| The Engine restarts (its start runs the sweep) | `alpha`'s idle session reads `archived: true` in the session list; its fresh session and `beta`'s idle session read `false` |
| Restore the idle session (`PATCH /p/alpha/api/sessions/<id>` `{archived:false}`) | `marked`; it reads `archived: false` |
| Restart again inside `min_interval_hours` | the restored session stays as it is |
| With `min_interval_hours: 0`, restart again | the restored session, still idle, is archived again |

```
engine: nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
alpha's saved sessions keys before: null
ok: the Engine takes both keys in one config body
ok: and reads them back as the profile's own
ok: nothing is archived before the Engine sweeps
after the sweep: alpha [["gtmworks-b6638b82-…",false],["gtmworks-78d8195a-…",true]]
ok: the idle session carries the Engine's own archived mark
ok: the fresh session is not archived
ok: a profile that leaves it off keeps its idle session
ok: the restore is taken
ok: the restored session reads as not archived
ok: a restart inside the interval leaves the restored session as it is
ok: the interval is a key of the same profile
after the next sweep: alpha [["gtmworks-b6638b82-…",false],["gtmworks-78d8195a-…",true]]
ok: a restored session still idle is archived again at the next sweep
```

## Verdict

The setting is the Engine's own and per Agent: an Agent's profile holds it, and its sweep is the Engine's. gtmworks
draws it on the Agent's page for a Manager and up and writes both keys there (`lib/agent-archive.mjs`), and keeps only
who changed it in the Company log. The mark the sweep writes is the one the Conversation lists already read and the
restore already clears (#881, #1098), so an archived Conversation shows and is restored as any other.

What a person should know, as the Engine does it: the sweep comes about once a day, so a Conversation is archived up to
a day after its limit; and a restored Conversation nobody writes in is archived again at the next sweep. gtmworks
allows whole days of one or more, as the control counts them; the Engine would take zero, which archives every session
at the next sweep.
