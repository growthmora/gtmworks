# What the pinned Engine does with one Agent's Routines (#31)

Measured on 2026-11-21 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `docker-compose.install.yml` pins, through the management listener, as `lib/hermes.mjs` calls it.

A Routine is a cron job of one Agent's own profile (ADR 0016, decision of 2026-11-16). Each route takes `?profile=`
(`hermes_cli/web_routers/cron.py`: list 735, create 750, update 781, pause 786, resume 791, trigger 796, delete 806).

| Step | Answer |
| --- | --- |
| Make `ag-a` and `ag-b` | 200 each |
| Create "Ads summary" on `ag-a`, `0 9 * * *`, zone `Africa/Cairo`, deliver `local` | 200: a 12-character hex id, `profile: ag-a`, `schedule: {kind: cron, expr: "0 9 * * *"}`, `next_run_at` 09:00 +02:00 |
| List `ag-a`, then `ag-b` | each holds its own job alone, each row naming its profile |
| Pause `ag-b`'s job with `?profile=ag-a` | **200: it is paused.** The profile is a hint; the Engine acts on whichever profile holds the id (`_job_owner_profile`) |
| Pause, resume `ag-a`'s job | 200 `paused` / `enabled: false`, then 200 `scheduled` |
| Change its schedule to `30 16 * * 4` | 200, the new expression and the next Thursday 16:30 +02:00 |
| Run now (trigger) on a profile with no model | 200 with `last_run_at` set, `last_status: blocked_config` and a `last_error` that names the Engine |
| Delete it | 200 `{ok: true}`, and the list is empty |

What gtmworks does with it:

- The pause through another profile's hint is why the driver finds a job in the Agent's own list first and never sends
  an id that is not there (`lib/hermes.mjs`, `ownRoutine`); `tests/agent-routines.test.mjs` holds the fake Engine to the
  same hint rule.
- Any `last_status` other than `ok` is a run that did not finish; a `last_error` that names the Engine is not shown.

## What a Routine's run is told

Read from the same image's `cron/scheduler.py` (2504-2512, `_resolve_cron_disabled_toolsets`,
`_resolve_cron_enabled_toolsets`): a job's run loads the profile's `SOUL.md` (the Agent's instructions and the team's
rules, which gtmworks writes there), its memory and its Skills, the Company's shared Skills (`team-lessons`,
`company-knowledge`) included, through the profile's own config. Its toolsets are the profile's `cron` platform tools
minus `agent.disabled_toolsets`, so everything gtmworks keeps off for the Agent stays off; `cronjob` is always off
inside a Routine's run (`cron.allow_agent_scheduling` stays false). Not reached: the Conversation a Routine was asked
for in, and anything gtmworks adds to a Conversation's Run only (its tools such as `save_rule` or `hand_to_agent`).
The result stays on the profile (`deliver: local`).

## A Routine's text, model and Skills (#1258)

Measured on 2026-12-02 on the same pinned image, with this release's `scripts/engine-managed.yml` and gtmworks's plugin
mounted as an install mounts them, against the probes' fake model, which keeps the model name each request asked for.
Run it again with `sh docs/engine-probes/routine-fields/run.sh` (about two minutes); a step that gets another answer
exits non-zero. Every change is one `PUT /api/cron/jobs/<id>?profile=` with `{updates:{…}}`
(`web_routers/cron.py` `_update_cron_job_sync`, `cron/jobs.py` `update_job`), answered with the job as the Engine keeps
it. What a run used is read from the request the run sent the model, not from the job.

| Question | Answer |
| --- | --- |
| Text and name | `{name, prompt}`: 200, both read back. The next run sends the new text, and no request holds the old one. A blank `prompt` on a job with no Skill is refused: 400 `agent cron jobs require a prompt, skill, or script`. |
| Model | `{model}`: 200, read back; the job's `provider` stays `null`. Its run asks the model for that name. `{model: null}` (or `""`) reads back `null`, and the run asks for the profile's own model (`cron/scheduler.py` `_load_cron_job_config`: the job's model, else `cron.model`, else the profile's `model.default`). The provider is the job's own `provider` field beside it, read the same way (`_resolve_job_runtime`). |
| Skills | `{skills: [names]}`: 200, read back (with the legacy `skill` as the first). Its run carries each Skill's whole text ahead of the prompt (`cron/scheduler_prompt.py` `_load_cron_skill_parts`). `{skills: []}`: read back `[]`, and the run carries no Skill's text; the profile's Skills index still names every Skill of the Agent, as in a Conversation. |
| A model the profile does not have | **Not refused**: 200, kept as written, and the run sends the name to the provider as it is; whether it runs is the provider's answer. |
| A provider the profile does not have | **Not refused at the write**: 200, kept. The run is blocked before the model is called: `last_status: blocked_config`, `last_error` names the unknown provider. |
| A Skill the profile does not have | **Not refused**: 200, kept. The run skips it with a notice in the prompt it sends and ends `ok`. |

What gtmworks does with it:

- The Engine checks none of the three when it is written, so gtmworks checks the choice before it writes: a model must
  be one the Company's Providers offer that Agent's profile (the same list as the Agent's own model,
  `lib/provider-models.mjs`), written as the job's `model` and `provider` together, and a Skill must be one the
  Agent's profile lists (`lib/engine/skills.mjs` `readSkills`). Any other is refused, nothing is written, and the screen
  says it was not kept and why. The answer the Engine gives is read back, and the screen shows what it holds.
- "The Agent's model" writes `model` and `provider` as `null`; "the Agent's Skills" writes `skills: []`.

## How a Routine runs, one-time runs and blueprints (#3707)

Read from the pinned image's source (`nousresearch/hermes-agent:v0.23.0`: `web_routers/cron.py`, `cron/jobs.py`,
`cron/blueprint_catalog.py`) on 2026-12-19; `tests/fake-hermes.mjs` answers as these routes do, and
`tests/routine-options.test.mjs` and `tests/routine-options.spec.ts` walk them.

| Field or route | What the Engine does |
| --- | --- |
| `repeat` | `"forever"`, a whole number or `null` in `{updates}`; read back as `{times, completed}`. A change between a one-time and a repeating schedule derives it again: one-time is `1`, repeating from one-time with `1` is `null`. |
| `grace_minutes` | 0 to 1440, cron schedules only: how late a missed run may still start. |
| `catch_up` | `true`, `false` or `null`: whether one run catches up after time offline. |
| `reasoning_effort` | `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, `ultra` or `null` (the model's own). |
| `enabled_toolsets` | `null` (the profile's tools) or a list; `[]` runs with none. gtmworks offers only toolsets on for the Agent. |
| `deliver` | Comma-joined targets: `local`, `bot-chat:<profile>` (the team chat, the row's switch) and connected platforms. |
| `failure_deliver` | Where a failed run's notice goes; empty clears it (the result's own target). |
| `monitor_url` | A page: a run wakes the Agent only if it changed since the last look. Exclusive with `monitor_script`. |
| `context_from` | Ids of the same profile's other jobs whose last result a run starts with. gtmworks refuses the job's own id. |
| One-time schedule | An ISO moment; one more than 120 s past is refused; a naive one is read in the Engine's timezone, so gtmworks always sends UTC (`2027-01-05T08:30:00Z`). |
| `GET /api/cron/delivery-targets?profile=` | `{targets:[{id, name, home_target_set, home_env_var}]}`; gtmworks drops `local` and every `bot-chat` target, and offers a platform with no home target only if the job already holds it. |
| `GET /api/cron/blueprints?profile=` | `{blueprints:[{key, title, description, category, fields:[{name, type, label, default, options, optional, strict, help}]}]}`, the built-ins `morning-brief`, `important-mail` and `custom-reminder` and any a plugin adds. |
| `POST /api/cron/blueprints/instantiate?profile=` | `{blueprint, values}`: the job as made; 404 for an unknown blueprint, 422 for a slot it refuses (its words come back to the person), 400 otherwise. The `deliver` slot is the team chat's switch in gtmworks; the timezone is set after with one `PUT` when the schedule is cron. |

Held, under ADR 0018 ("the tools that run inside the Engine's container stay off", the rule ADR 0042 applies to each
toolset): `script`, `no_agent`, `monitor_script` and `workdir` run code or read a folder inside the Engine's container,
so gtmworks takes none of them from a person or an Agent; the two capability rows say so. The one script it writes is its
own fixed file, for "Only when something is new" (#4204, ADR 0079, [routine-look](routine-look.md)). A job that already
holds one says "Runs a script on the engine" on its row, and its other fields still change. `/loop`, `/heartbeat` and
`/suggestions` are chat commands with no route of their own: the Routines tab opens the Agent's chat with the command in
its box (`lib/said-command.mjs`).

## How a run ended

Measured on 2026-12-23 on the same pinned image: a job whose model answered one tool call and then refused, five seconds an answer.

| Question | Answer |
| --- | --- |
| When `last_run_at` is stamped | As the run **ends**, after its result was delivered (`cron/jobs.py` `_record_run_outcome`): 13.9 s after that run's `started_at`. |
| What the run history says of it | Nothing: its row's title is the session's own, as any finished run's. The Engine names a stopped and a missed run in the title (`web_routers/cron.py` `_with_cancel_reasons`, `_execution_status_title`), and a failed one only when it left no session. |
| Where it is said | The job's own ledger, `cron/executions.py` `list_executions`: `completed`, `failed`, `cancelled`, `missed`, or `unknown` for one whose owner went away, as in a restart. A session's row names its run by `cron_execution_id`. gtmworks's plugin adds the ledger's word to each row (`GET /api/plugins/gtmworks/routine-runs/<job>`, `ended_as`). |
| Whether a run is still going | `scheduler_owned`. `is_active` is five minutes without a word, which a long tool call outlasts. |
| `last_status` | `ok`, `error`, `blocked_config` (stopped before its script and its model), `delivery_failed`, `cancelled`, and `delivery_queued` for a run that went well and whose result waits to be sent. |
