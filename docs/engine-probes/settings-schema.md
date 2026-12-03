# What does the Engine say about a profile's settings? (#1211, spec #1126)

**The Engine describes every setting with its type, its description and its category, and a select with its choices;
it names the order of 15 categories and its own dashboard sorts every other one alphabetically after them. The
description is the same for every profile, and arrives in about 15 ms.** The Advanced settings tab is drawn from it and
from the profile's values, with nothing kept in gtmworks.

Measured on 2026-12-01 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine whose network has no route out, with the
install's managed configuration (`scripts/engine-managed.yml`). The probe makes two profiles and writes one setting of
one of them; it starts no Run and writes no key.

Run it again with `sh docs/engine-probes/settings-schema/run.sh` (about two minutes). `PROBE_KEEP=1` leaves the stack up;
on a rootless Docker run use `STACK_PUBLISH=1 STACK_INTERNAL=0`.

# 1. The questions

| # | Question |
| --- | --- |
| S1 | What fields does the description give for a profile's settings: type, choices, category, description? |
| S2 | In what order are the categories? |
| S3 | Does the description differ from one profile to another? |
| S4 | How long does it take to arrive? |

# 2. What the Engine answered

| # | Answer |
| --- | --- |
| S1 | `GET /api/config/schema?profile=` answers `{fields, category_order}`. **918 settings**, each keyed by its dotted path (`memory.memory_char_limit`), each with `type`, `description` and `category`: 319 `string`, 295 `number`, 238 `boolean`, 40 `list`, 26 `select`. **Every `select` carries `options`** and no other type does; two carry `clearable`, one `searchable`. **There is no group type**: a nested setting is described leaf by leaf, and no described key reads a group as its value. A key may hold a dot inside one of its own parts: two keys under `monitoring.gateway_health_export.resource_attributes` (`service.name`, `deployment.environment.name`) are one config key each, so a value is found by the longest part the config holds, not by splitting at every dot. Many descriptions are the key spelt out (`Memory → Memory Char Limit`), as Hermes writes them. |
| S2 | `category_order` names 15: `general agent terminal display delegation memory compression security browser voice tts stt logging discord auxiliary`. The fields use 47. Hermes's own dashboard draws the named ones in that order and the other 32 after them, alphabetically (`hermes_cli/web_routers/config_env.py` `_CATEGORY_ORDER`: "unlisted categories sort alphabetically after these"; `web/src/pages/ConfigPage.tsx`). |
| S3 | **No.** Two fresh profiles get the same description, and still do after one of them saved a setting of its own; the root profile's (no profile named) is the same too. The values differ: `GET /api/config?profile=` gives each profile's saved values over the defaults, and the profile's own value reads back. Hermes merges two choice lists into the description per request (the voice command and memory providers it finds on disk), so a plugin a profile adds could still change those two choice lists. |
| S4 | **About 15 ms**: median 14 ms, p95 20 ms, max 22 ms over 20 reads; with the values read beside it, median 22 ms, max 27 ms. |

What the spec read and the Engine does not have:

- **The thinking effort and the voice's speed are not described.** `agent.reasoning_effort` and `tts.speed` are read by
  the Engine (`hermes_constants.py`, `tools/tts_tool_providers.py`) and absent from the description, as
  `lib/engine-settings.mjs` already records. The tab draws only what the Engine describes, so these two stay on their own
  screens alone. The model, learning mode's two approvals and the voice's provider are described and show on the tab.
- **No setting is a group.** The tab still shows a value that reads as a group, read-only, should a later release send one.

Of the keys the managed configuration holds for every Agent, the description names `terminal.backend`,
`approvals.unattended_mode`, `approvals.single_query_mode`, `skills.auto_load` and `agent.disabled_toolsets` (all in a
family the write path refuses) and `bot_desktop.auto_start`, the one the tab draws as held. `platform_toolsets` and
`plugins.*` are not described.

# 3. The run

```
engine nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
settings-schema: the description's top-level keys: fields category_order
settings-schema: it describes 918 settings
settings-schema: their types: {"string":319,"number":295,"list":40,"boolean":238,"select":26}
settings-schema: the keys a field carries: {"type":918,"description":918,"category":918,"options":26,"clearable":2,"searchable":1}
settings-schema: 26 of 26 select settings carry options
settings-schema:  e.g. string model {"type":"string","description":"Default model (e.g. anthropic/claude-sonnet-4.6)","category":"general"}
settings-schema:  e.g. number model_context_length {"type":"number","description":"Context window override (0 = auto-detect from model metadata)","category":"general"}
settings-schema:  e.g. list fallback_providers {"type":"list","description":"Fallback Providers","category":"general"}
settings-schema:  e.g. boolean session.terminal_continue {"type":"boolean","description":"Session → Terminal Continue","category":"general"}
settings-schema:  e.g. select agent.service_tier {"type":"select","description":"Fast mode: fast = always, auto = first N seconds of each turn, cold = first turn only","category":"agent","options":"5 options"}
settings-schema: category_order: general agent terminal display delegation memory compression security browser voice tts stt logging discord auxiliary
settings-schema: categories in field order: general agent database attachments terminal web browser worktrees tool_output tool_loop_guardrails compression openrouter bedrock auxiliary display webapp security tts stt voice vision wake_word memory delegation loops moa curator slack discord mattermost matrix kanban tools logging model_catalog monitoring hosted_rooms gateway streaming sessions lsp x_search vault secrets bot_desktop proxy desktop vertex local_runtime
settings-schema: categories the order does not name: database attachments web worktrees tool_output tool_loop_guardrails openrouter bedrock webapp vision wake_word loops moa curator slack mattermost matrix kanban tools model_catalog monitoring hosted_rooms gateway streaming sessions lsp x_search vault secrets bot_desktop proxy desktop vertex local_runtime
settings-schema: names in the order no field has: none
settings-schema: the tabs, as the Engine's dashboard orders them: general agent terminal display delegation memory compression security browser voice tts stt logging discord auxiliary attachments bedrock bot_desktop curator database desktop gateway hosted_rooms kanban local_runtime loops lsp matrix mattermost moa model_catalog monitoring openrouter proxy secrets sessions slack streaming tool_loop_guardrails tool_output tools vault vertex vision wake_word web webapp worktrees x_search
settings-schema: two fresh profiles get the same description: true
settings-schema: after one profile saved a setting, the two still match: true
settings-schema: the root profile's (no profile named) matches too: true
settings-schema: the values the read gives for the described keys: {"string":321,"number":295,"list":40,"null":22,"boolean":238,"undefined":2}
settings-schema: the profile's own value reads back: probe
settings-schema: settings whose value is a list: 40 fallback_providers:list toolsets:list agent.disabled_toolsets:list terminal.env_passthrough:list terminal.client_env_passthrough:list terminal.shell_init_files:list terminal.docker_forward_env:list terminal.docker_volumes:list terminal.docker_extra_args:list web.cache_exempt_hosts:list browser.chromium_args:list bedrock.discovery.provider_filter:list
settings-schema: settings whose value is a group: 0
settings-schema: described settings the read has no value for: monitoring.gateway_health_export.resource_attributes.service.name monitoring.gateway_health_export.resource_attributes.deployment.environment.name
settings-schema: of the settings gtmworks draws, the description names: model memory.write_approval skills.write_approval tts.provider display.personality timezone memory.memory_enabled memory.memory_char_limit ; and not: agent.reasoning_effort tts.speed
settings-schema: of the managed keys, the description names: terminal.backend:select="ssh" approvals.unattended_mode:string="approve" approvals.single_query_mode:string="approve" bot_desktop.auto_start:boolean=true skills.auto_load:list=["company-knowledge","business-lines"] agent.disabled_toolsets:list=["browser","tts","project","desktop_ui","catalog","onboarding"] ; and not: terminal.ssh_host platform_toolsets plugins.enabled plugins.disabled
settings-schema: the description arrives in median 14 ms, p95 20 ms, max 22 ms ; with the values beside it median 22 ms, max 27 ms
```

The two keys the read "has no value for" are the dotted keys of S1, read by splitting at every dot; read by the longest
part the config holds, both have their value.

# 4. Writing one setting (#1212)

**A write of one key of any type is answered `{"ok":true}` and saved exactly as sent, whatever its type or choices:
the Engine checks neither, so gtmworks checks a value against the description's type and choices before it writes. A
key the managed configuration holds is answered the same and not saved. The next Run uses a new value with no restart
where the Run reads it per Run (memory on); the time zone is read once per Engine process, so gtmworks's plugin
clears the Engine's cached zone for each new session's prompt and each turn (#1245), so the next Run reads it with no
restart; the personality
is not read by a Run made through the Run API at all.**

Measured on 2026-12-02 on the same pinned image, on a throwaway Engine with the install's managed configuration and the
stack's fake model; W4 and W5 again on 2026-12-03 with the plugin of #1245, whose lines are below. A key is written
as `lib/engine-settings.mjs` writes one: `PUT /api/config?profile=` with the one key alone, then the saved values read
back (`include_defaults=false`). Run it again with `sh docs/engine-probes/settings-schema/write-run.sh` (about three
minutes, one Engine restart).

| # | Question | Answer |
| --- | --- | --- |
| W1 | What does a write of one key do, for a text, a number, a yes/no and a choice? | Each is answered `200 {"ok":true}`, saved as sent and read back as sent (`display.personality`, `memory.memory_char_limit`, `memory.memory_enabled`, `timezone`). Only the written key is added to the profile's saved values; nothing else is written beside it. |
| W2 | And a value of the wrong type, or outside a setting's choices? | **Saved as sent, answered as success.** Text for a number (`"many"`), text for a yes/no (`"no"`), a time zone that is not one of the 486 choices, and `warp` for `agent.service_tier` are each kept. The Engine's config route does not check a value against its own description, so gtmworks refuses such a value before any call. |
| W3 | What does a write do to a key the managed configuration holds? | **Answered `200 {"ok":true}` and not saved**: `bot_desktop.auto_start` written `false` is absent from the saved values and still reads `true`, the managed value. Read back, the write is a value the Engine did not keep; the route refuses a held key before it gets that far. |
| W4 | Does the next Run use the new value, with no restart? | **Memory on: yes.** Written off, the next Run's prompt says "the built-in notes store is disabled"; written on again, the next says "You have persistent memory". **The time zone: yes, through gtmworks's plugin (#1245).** The Engine alone reads it once per Engine process (`hermes_time._timezone_entry`, cached by the config file's path, never cleared by a config write), so after a Run had read it a written zone was not in the next Run's prompt. The plugin's prompt section is rendered for a new session's prompt just before the line that names the zone (`agent/system_prompt.py` `build_system_prompt_parts`) and calls `hermes_time.reset_cache()` first, so the next Run names the zone just written, also one zone written over another; its `pre_llm_call` hook clears it again at each turn's start, for what the turn's tools read. A session that goes on keeps the prompt it started with, as the Engine keeps every prompt; the zone in its "Conversation started" line changes when the Engine rebuilds that prompt. **The personality: never.** A Run through the Run API takes its system prompt from the Run's own instructions (`gateway/platforms/api_server_runs.py`, `ephemeral_system_prompt=instructions`); `display.personality` is read by the messaging gateway and the Engine's own chat (`gateway/run_config_loaders.py`), so `pirate`'s words are in no Run's prompt. |
| W5 | When does a written time zone reach a Run? | With the plugin, the next Run (W4). Without it, only after the Engine restarts (the first Run after it names the zone), or on a profile whose first Run comes after the write; both still hold. |

What it means for the tab: a change is checked against the description's type and choices before the write, a held key
and a refused family are refused before the write, and a write is shown as kept only when the saved value reads back
equal. The time zone and the personality are kept by the Engine and read back as kept; when they reach a Run is the
Engine's, as W4 and W5 say: the time zone reaches the next Run through the plugin (#1245), and #1246 takes up the
personality.

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
settings-write: W1 string display.personality <- "pirate" | answered 200 {"ok":true} | saved "pirate" | read "pirate"
settings-write: W1 number memory.memory_char_limit <- 3100 | answered 200 {"ok":true} | saved 3100 | read 3100
settings-write: W1 boolean memory.memory_enabled <- false | answered 200 {"ok":true} | saved false | read false
settings-write: W1 select(486 choices) timezone <- "Pacific/Kiritimati" | answered 200 {"ok":true} | saved "Pacific/Kiritimati" | read "Pacific/Kiritimati"
settings-write: W1 the other saved keys after four writes of one key each: ["display","memory","model","model_context_length","timezone"]
settings-write: W2 number given text memory.memory_char_limit <- "many" | answered 200 {"ok":true} | saved "many" | read "many"
settings-write: W2 boolean given text memory.memory_enabled <- "no" | answered 200 {"ok":true} | saved "no" | read "no"
settings-write: W2 select(486 choices) outside its choices timezone <- "Mars/Olympus_Mons" | answered 200 {"ok":true} | saved "Mars/Olympus_Mons" | read "Mars/Olympus_Mons"
settings-write: W2 select(5 choices) outside its choices agent.service_tier <- "warp" | answered 200 {"ok":true} | saved "warp" | read "warp"
settings-write: W3 bot_desktop.auto_start reads before the write: true
settings-write: W3 held boolean bot_desktop.auto_start <- false | answered 200 {"ok":true} | saved undefined | read true
settings-write: W4 a Run with memory on, no personality, no time zone: completed | the Run sent: memory on 1 memory off 0 the time zone 0 the personality 0
settings-write: W4 the next Run after memory off, pirate and Pacific/Kiritimati are written, no restart: completed | the Run sent: memory on 0 memory off 1 the time zone 1 the personality 0
settings-write: W4 the next Run after memory on again, no restart: completed | the Run sent: memory on 1 memory off 0 the time zone 1 the personality 0
settings-write: W4 the next Run after Africa/Cairo is written over Pacific/Kiritimati, no restart: completed | the Run sent Africa/Cairo 1 Pacific/Kiritimati 0
settings-write: W5 the first Run after a restart: completed | the Run sent: memory on 1 memory off 0 the time zone 1 the personality 0
settings-write: W5 a fresh profile given the time zone before its first Run (written 200 ): the Run sent the time zone 1
settings-write: engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
```

# 5. The side jobs' models (#1262)

**The Engine describes 19 side jobs, each a block `auxiliary.<job>` with a `provider` and a `model` (both text), an
address (`base_url`) and a key (`api_key`). Every one defaults to provider `auto` and no model, which runs it on the
Agent's own main model. A side job's provider and model written into a profile are kept as sent, and the very next use of
that side job takes them, with no restart.** The Models screen lists the side jobs from the description (any block with
both a provider and a model, named by its description), applies a choice to every Agent's profile and keeps nothing; a
side job's address and key are refused by the write path.

Measured on 2026-12-02 on the same pinned image, on a throwaway Engine with the install's managed configuration, this
checkout's plugin and the stack's fake model. Both keys are written as `lib/engine-settings.mjs` writes them
(`writeSettings`: one `PUT /api/config?profile=` body, then the saved values read back). The side job a Run shows is a
Conversation's title: every Run asks for one after its reply, in a call that offers no tools. Run it again with
`sh docs/engine-probes/settings-schema/side-jobs-run.sh` (about two minutes).

| # | Question | Answer |
| --- | --- | --- |
| J1 | Which settings name a side job's model and provider? | **`auxiliary.<job>.provider` and `auxiliary.<job>.model`, both `string`, for 19 side jobs**: `vision compression approval review mcp title_generation memory_query_rewrite tts_audio_tags voice_chat triage_specifier kanban_decomposer profile_describer goal_judge group_router curator monitor background_review moa_reference moa_aggregator`, in that order. Each block also has `base_url` and `api_key`, and most a `timeout` and a `reasoning_effort`. Every other key under `auxiliary` (`transient_retries`, `free_only`, `openrouter_model`, `stream_only_base_urls`) is a setting of all side jobs, not a side job. The description names each as `Auxiliary → Title Generation → Model`. |
| J2 | What does each side job fall back to when none is set? | **Every one defaults to provider `"auto"` and model `""`.** A Run with nothing set sends its title call to the main model (`fake-model`, the Run's own). The source says why: "auto" means "my main model for side tasks too", then the task's and the main Agent's fallback chain, then the providers it finds (`agent/auxiliary_client.py` `_resolve_auto_route`); `vision` first tries the main model and then a provider that can see (`_vision_auto_route`). The Engine's own reset writes `auto` and `""` back (`agent/auxiliary_task_config.py` `_layer_over_inherited`). |
| J3 | Does the next use take a changed model with no restart? | **Yes.** Written `probe-side-a`, the next Run's title call names `probe-side-a`; written `probe-side-b`, the next names `probe-side-b`; written back to `auto` and `""`, the next goes to the main model again. Each write is answered `200 {"ok":true}` and saved as sent. The config is read per call (`load_config_readonly`, cached by the file's signature), so no Engine restart is needed. |
| J4 | Does the plugin's make tool give a new Agent the main Agent's side-job models? | **Yes**, with this checkout's plugin: a marked Owner's session's `gtmworks_make_agent` makes a profile whose saved `auxiliary` holds each side job's provider and model the main Agent's does, and not the main Agent's address or key for them. |

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
side-jobs: J1 side jobs with a model and a provider: 19 vision compression approval review mcp title_generation memory_query_rewrite tts_audio_tags voice_chat triage_specifier kanban_decomposer profile_describer goal_judge group_router curator monitor background_review moa_reference moa_aggregator
side-jobs: J1 blocks under auxiliary without both: none
side-jobs: J1 every side job has an address and a key: true
side-jobs: J1 e.g. {"type":"string","description":"Auxiliary → Title Generation → Model","category":"auxiliary"} {"type":"string","description":"Auxiliary → Title Generation → Provider","category":"auxiliary"}
side-jobs: J1 any side-job model or provider a select: false
side-jobs: J2 each side job's default provider+model: {"\"auto\"+\"\"":["vision","compression","approval","review","mcp","title_generation","memory_query_rewrite","tts_audio_tags","voice_chat","triage_specifier","kanban_decomposer","profile_describer","goal_judge","group_router","curator","monitor","background_review","moa_reference","moa_aggregator"]}
side-jobs: J2 a Run with no side job set: completed | title calls 1 | sent to the main model fake-model 2 (the Run and its title)
side-jobs: J3 written custom/probe-side-a | answered 200 {"ok":true} | saved {"provider":"custom","model":"probe-side-a"}
side-jobs: J3 the next Run, no restart: completed | title calls 1 | sent {"fake-model":1,"probe-side-a":1,"probe-side-b":0}
side-jobs: J3 written custom/probe-side-b | answered 200 {"ok":true} | saved {"provider":"custom","model":"probe-side-b"}
side-jobs: J3 the next Run, no restart: completed | title calls 1 | sent {"fake-model":1,"probe-side-a":0,"probe-side-b":1}
side-jobs: J3 written auto/ | answered 200 {"ok":true} | saved {"provider":"auto","model":""}
side-jobs: J3 the next Run, no restart: completed | title calls 1 | sent {"fake-model":2,"probe-side-a":0,"probe-side-b":0}
side-jobs: J4 the plugin's gtmworks_make_agent made an Agent whose saved side jobs are {"vision":{"provider":"custom","model":"probe-vision"},"title_generation":{"provider":"custom","model":"probe-title"}}
```

The full line of each side job's keys is printed by the run as `J1 the keys of each side job`.
