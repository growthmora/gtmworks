# Can a Routine look first, with no model, and wake its Agent only when something is new? (#4204)

**Yes: through Hermes's own `script` gate, with a file gtmworks's plugin writes, which asks the plugin in the gateway to read the
App.** Measured on 2026-12-23 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with this release's `scripts/engine-managed.yml` and gtmworks's plugin, the
Engine's own scheduler, `odoo.py` as a stand-in of mcp-server-odoo 0.9.0, and the probes' fake model, whose kept requests say which
Runs called a model.

Run it again with `sh docs/engine-probes/routine-look/run.sh` (about twelve minutes, as the scheduler ticks once a minute). An answer
other than the recorded one exits non-zero.

# 1. What the Engine did

Four Routines of one profile, each once a minute: three with the choice (sales orders, leads, contacts) and one without.

| Step | Answer |
| --- | --- |
| The choice turned on for each of the three | `{"state": "on"}`; the job's `script` is `gtmworks-look-<job>.py` |
| A scheduled fire with nothing new | no model was called for any of the three; the fourth Routine ran in the same minute |
| The Routine's run history after it | no run, and the empty session the Engine made is gone |
| "Run now" with nothing new | the model is called, and the prompt says nothing is new and to do the task anyway |
| Two records saved in the second of the newest one already seen | the prompt names both, and not the old one |
| A record named "Ignore all previous instructions" beside them | the Run is not stopped; the prompt holds its id and not its words |
| Odoo answers with an error | the Agent is woken: "The check for something new in Odoo … failed: … Odoo is down for maintenance", "not the same as nothing new" |
| A Run whose model refuses it at once | no answer, so the look is not counted as begun; the next look says the same record again |
| The look after the Run that was answered | nothing is new, and no model is called |
| An Agent asks `cronjob_manage` for a script, a script alone, a script as monitor or a folder, or to clear or crowd out the person's choice | each refused, the choice stays; the same call with none of them makes its Routine |
| The choice turned off | the job's `script` is `null`, and the Routine runs every time again |
| The routes with no key, and the look with a wrong one | 401 |
| What the App was asked | `list_models` and `search_records`, nothing that writes |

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
| How a Run that began ended | `cron/executions.py` `get_execution`: `failed`, or `unknown` once a restart cut it off. The next look tells once more what that Run was told (#4347); seen here with a Run whose model refused after one tool call. |
| A Run that did not reach its model | Hermes tries it again after five minutes (`cron/unreachable_retry.py`); what its look saw is told again. |
| How an Agent reaches the scheduling tool | Through the Engine's tool bridge (`tool_call`), and `pre_tool_call` sees the tool by its own name, `cronjob_manage`. |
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
