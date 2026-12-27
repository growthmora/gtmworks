# Can a Routine start when other Agents' Routines finish, with their results in hand? (#5424)

**Yes: gtmworks's plugin reads the sources' run ledgers from the gateway, asks Hermes for a run of the waiting Routine, and hands
it the results through Hermes's own `script` gate.** Measured on 2026-12-27 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, unmodified, with this release's `scripts/engine-managed.yml` and gtmworks's plugin, the
Engine's own scheduler, and the probes' fake model, whose kept requests say which Runs called a model and what they were told.

Run it again with `sh docs/engine-probes/routine-after/run.sh` (about twenty minutes, as the scheduler ticks once a minute and a
retry waits five). An answer other than the recorded one exits non-zero.

# 1. What the Engine did

Three profiles: Lead, whose Routines wait, and Nora and Omar, whose Routines they start after. Lead's tool is called on the
Engine's own chat socket, as a person's message in a private Conversation marked for an Administrator.

| Step | Answer |
| --- | --- |
| A1 The tool in a Run no Administrator wrote | refused: "Only an Administrator …" |
| A2 The tool for an Administrator, by the names people use | set, for each of four Routines |
| A3 A Routine that would wait for itself through another | refused |
| A4 The waiting job | its `script` is `gtmworks-after-<job>.py` |
| B1, B2 Two sources of two other profiles, the second ending 47 s after the first | one run, told both final replies, each line quoted, and nothing of what the sources were asked |
| B3 From the last source's end to that run's start | 73 s |
| B4 That run in the waiting profile's ledger, read from outside it | no `scheduled_instant`: a run that was asked for |
| C1, C2 The Routine's own time, once the day's run was made | no model was called; the row shows the run before it, and each source as done |
| C3 "Run now" after it | the model is called, and told that the run is outside the schedule and how things stand |
| D1 The latest time with one of two sources not run | the model is called, told the one result and that the other "has not run", with no good run known |
| D2 That source then finishes | one more run, told both, and what the run before went without |
| E1 A paused Routine whose sources both finished | still paused, no run |
| E2 Hermes's own `trigger_job` on a paused job | it switches the job on, so the plugin looks at the pause first, under the store's own lock |
| E3 A Routine linked after that wait | started by the watch and the scheduler, so both went on through it |
| E4 A run whose model never answers | started once more about five minutes later, and never a third time |
| E5 At the end | two runs of each Routine that had its sources, none of the paused one |
| F1 An Agent's `cronjob_manage` that clears the script or puts a page in its place | the gate stays, and no page is watched |
| F2 The gate's route with a key that is not the profile's | 401 |
| F3 The tool's `remove` | the job's `script` is `null`, and its schedule is as it was |

# 2. What was read in the image

| Question | Answer |
| --- | --- |
| Another profile's jobs, from the gateway | `hermes_cli/web_server_cron.py` `_cron_store_scope(home)` enters a profile's store, whichever profile asks; the gateway's own list of profiles is `gateway/run.py` `_multiplex_profile_homes`. |
| Another profile's runs | `cron/executions.py` `list_executions` inside that scope. The ledger keeps a profile's last thousand fires, every Routine's together, so the plugin remembers each source's last good run itself. |
| The answer of one run | The session Hermes made for that run alone, by the run's id (`job_runs`, `cron_execution_id`): its last assistant message. |
| Asking for a run | `cron/jobs.py` `trigger_job(job, extra_prompt)`. The words stay on the job as `manual_run_prompt` until the run ends, which is how the gate knows a start of gtmworks's own. |
| A run asked for in the minute of the Routine's own time | Hermes makes the two one run (`cron/extra_fire.py` `pending_slot`), so it stands for that time. |
| The Routine's own time while a run of it is going | Hermes moves on to the next one and notes nothing (`cron/scheduler_tick.py` `_advance_or_drop_recurring`), so the plugin starts that day's run once the other ends. |
| A run whose model could not be reached | Hermes tries it again, but not a job with a script (`cron/unreachable_retry.py`), so the plugin's one retry covers it. |
| A silent answer | `gateway/response_filters.py` `is_autonomous_silence_response`. |
| A prompt that reads as orders to the Agent | The Run is stopped, script output included, so the plugin asks the same scan first (`cron/prompt_scan.py` `_scan_cron_skill_assembled`). |

# 3. What it asks of gtmworks

- The probe runs again at each bump of the pin (`docs/agents/checks.md`): every name above is the Engine's own.
- Hermes's ledger holds the fire that woke nobody as `completed`. The plugin keeps which they are, and the Routine's runs, its last
  run and Numbers leave them out.
