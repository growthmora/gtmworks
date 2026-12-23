# Can a Routine look first, with no model, and wake its Agent only when something is new? (#4204)

**Yes: through Hermes's own `script` gate, with a file gtmworks's plugin writes, which asks the plugin in the gateway to read the
App.** Measured on 2026-12-23 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with this release's `scripts/engine-managed.yml` and gtmworks's plugin, the
Engine's own scheduler, `odoo.py` as a stand-in of mcp-server-odoo 0.9.0, and the probes' fake model, whose kept requests say which
Runs called a model.

Run it again with `sh docs/engine-probes/routine-look/run.sh` (about six minutes, as the scheduler ticks once a minute). An answer
other than the recorded one exits non-zero.

# 1. What the Engine did

@@TABLE@@

# 2. What was read in the image

| Question | Answer |
| --- | --- |
| Where a script runs | A subprocess of the gateway, as the gateway's user, from the profile's `scripts/` folder only (`cron/scheduler_script.py`). `HERMES_HOME` is the profile's; none of `API_SERVER_KEY`, `API_SERVER_HOST` and `API_SERVER_PORT` is in its environment, and the listener is not on loopback, so the plugin writes the address to `plugin-data/gtmworks/look.address` as the gateway starts. |
| "Run now" pressed on the management listener | Runs in the gateway too (`cron/scheduler_authority.py`), so the App is reached the same way. |
| How a look knows a run was asked for by hand | Hermes's ledger holds the moment a run was scheduled for, and none for one asked for by hand (`cron/executions.py` `scheduled_instant`, `cron/jobs.py` `claim_job_for_fire`). |
| When a Run has started | The plugin hook `post_api_request` fires once a model answered, with `ctx.current_cron_execution()` naming the job and the run. |
| What a fire leaves behind | An empty session, made before the script runs (`gateway/session_cron.py` `_create`), listed as a run that is still active for five minutes. The plugin removes it with `delete_session_if_empty`. The fire's note stays in `cron/output/`, under Hermes's own limit. |
| A Routine whose provider Hermes cannot resolve | Stopped before the script (`blocked_config`), so no look is made and nothing is lost. |
| A Routine set to run a number of times | Each look counts as one, whatever it found (`cron/jobs.py` `mark_job_run`); "How it runs" says so. |
| `monitor_url` beside a script | The page is looked at first, and one that did not change stops the run before the script, by hand too (`cron/scheduler.py` `_prepare_job_prompt`), so gtmworks takes one or the other. |
| A prompt that reads as orders to the Agent | The Run is stopped, script output included (`cron/scheduler_prompt.py` `_scan_assembled_cron_prompt`). |
| A Run that did not reach its model | Hermes tries it again after five minutes (`cron/unreachable_retry.py`); what its look saw is told again. |
| Two route factories of one plugin | Hermes wires each by plugin and qualified name (`gateway/platforms/base.py` `_wire_plugin_handlers`), so a second one called `register.<locals>.wire` is skipped without a word. Each module names its own. |

# 3. What Odoo gives

Read in mcp-server-odoo 0.9.0's own code (`tools.py`, `schemas.py`):

- `search_records` answers `{records, total, limit, offset, …}`, at most 100 records a call, `total` counted by Odoo.
- A record's `write_date` is given to the second, though Odoo keeps it finer, so two records of one second look the same.
- A record is dated when its change began and appears when it was saved. One saved late can carry a time before the newest one seen.

- `list_models` stops at 500 kinds and says how many there are; `get_fields` gives 60 fields unless all are asked for.
- `total` can count records that are then held back, so a page with none of them is a failed look.

So a look asks for every record dated from ten minutes before the newest one seen, less those seen with the same time
(`odoo_records.py`).

# 4. What it asks of gtmworks

- The probe runs again at each bump of the pin: the plugin leans on `_profile_runtime_scope`, `listener_base_url`, `_cron_store_scope`,
  `cancellable_execution`, `list_cron_job_runs` and `delete_session_if_empty`, which are the Engine's own names.
