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
