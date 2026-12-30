# What does the Engine give an Agent's model, personality and context settings? (#3707, slice 5)

**Every one of them is the Engine's own, scoped to one profile.** The personality, time zone and context settings are
written through `PUT /api/config` and saved as sent. The video backend is picked through the Engine's own toolset picker,
as the image backend is. Mixture of Agents is a profile's presets, read and written whole through `/api/model/moa`. How
much of a subscription is spent rides on the model list as `usage`. gtmworks keeps nothing of them.

Measured on 2026-12-20 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins. The Engine ran unmodified on a throwaway stack whose network has no route
out, with the install's managed configuration (`scripts/engine-managed.yml`) and gtmworks's plugin. The probe makes one
profile, writes seven of its settings, picks its video backend with a test key, saves a Mixture of Agents preset and reads
the model list, the sub-agent backends and the local model runtime. It writes no real key and starts no Run.

Run it again with `sh docs/engine-probes/models/run.sh` (about two minutes). `PROBE_KEEP=1` leaves the stack up.

# 1. The questions

| # | Question |
| --- | --- |
| M1 | Which personalities does the Engine ship, and which names mean none? |
| M2 | Are `display.personality`, `timezone`, `compression.enabled`, `compression.threshold`, `prompt_caching.cache_ttl`, `tool_output.max_bytes` and `tool_loop_guardrails.hard_stop_enabled` described and kept? |
| M3 | What does the video backend picker answer, what does a pick write, and which rows can run with no key? |
| M4 | What does `/api/model/moa` hold on a fresh profile, what does a write need, and what does it keep? |
| M5 | Where does the Engine say how much of a subscription is spent? |
| M6 | Which backends can route a sub-agent to another model? |
| M7 | Can a profile run a local model? |

# 2. What the Engine answered

| # | Answer |
| --- | --- |
| M1 | 14 built-in personalities: `helpful`, `concise`, `technical`, `creative`, `teacher`, `kawaii`, `catgirl`, `pirate`, `shakespeare`, `surfer`, `noir`, `uwu`, `philosopher`, `hype`. The names `""`, `default`, `neutral` and `none` mean none. |
| M2 | **Yes.** `display.personality` is a `string` (fresh: `""`), `timezone` a searchable, clearable `select` of 486 IANA names (fresh: `""`, the system's), `compression.enabled` a `boolean` (fresh: `true`), `compression.threshold` a `number` (fresh: `0.5`), `prompt_caching.cache_ttl` a `string` (fresh: `5m`; the Engine reads `5m`, `1h`, `auto` or `off`), `tool_output.max_bytes` a `number` (fresh: `50000`) and `tool_loop_guardrails.hard_stop_enabled` a `boolean` (fresh: `false`). Each write answered `200 {"ok":true}` and was saved as sent. |
| M3 | `GET /api/tools/toolsets/video_gen/config` lists `Nous Subscription` (`needs_auth`, `requires_nous_auth`), `DeepInfra`, `FAL` and `OpenRouter` (`needs_keys`) and `xAI Grok Imagine` (`needs_auth`, `post_setup: xai_grok`); a fresh profile uses none. A pick answers `200` even with no key. With a test `FAL_KEY` the FAL row is `ready` and active, the saved config holds `video_gen: {provider: fal}` and the models route lists FAL's models. A row the Engine does not know is refused `400`. |
| M4 | A fresh profile holds the Engine's default preset: `openai-codex/gpt-5.5` and `openrouter/deepseek/deepseek-v4-pro`, combined by `openrouter/anthropic/claude-opus-4.8`. A full `PUT` answers `200` and the next `GET` reads it back. A preset with no aggregator is refused `422` ("aggregator: provider and model are required"); one adviser is accepted. The privacy filter is kept. The saved config holds only what differs from the default; `GET` merges it. |
| M5 | On each signed-in row of `GET /api/model/options`, from the Engine's own cache (`hermes_cli/inventory.py` `_apply_usage`): `usage.windows` (`label`, `used_percent`, `resets_at`, `scope` `account` or `model`) for a provider with one account, `usage.accounts` (`id`, `label`, `windows`, `state`, `resets_at`) for one with several. The account's `label` is its pool entry's (an email). Usage too old to trust is left off. With no key on the stack, the list held only the `moa` and `custom` rows, with no `usage`. |
| M6 | `GET /api/delegation/routing` lists one backend, `default`: every sub-agent uses `delegation.model` and `delegation.provider`, else the parent's model. No backend routes by model map or profile on this image. |
| M7 | `GET /api/local-models/status` reads `runtime_installed: false` and `models_dir: /opt/data/models`: a local model runs and downloads on the Engine's own machine and disk, which every Company shares. |

# 3. What gtmworks does with it

- **Personality and context**, on the Agent's Settings tab (`app/agent-working.tsx`): its personality (six of the
  Engine's, or none; any other given in a chat with `/personality` is named), its time zone, compression and when it
  starts, how long prompts are cached, how much of a tool's output it reads and whether a tool loop stops it. Each goes
  through the one write path for an Engine setting (`POST /api/agent-settings`), Administrators only.
- **Videos are made with**, in Settings › Tools: the backends the main Agent's profile can run now, never the Nous row,
  applied to every Agent at once (`lib/video-provider.mjs`, `lib/company-apply.mjs`), and a new Agent starts with the main
  Agent's.
- **Mixture of Agents**, in Settings › Models: one to six advisers and the model that combines their answers, picked from
  the models the Company's Providers offer, written to every Agent's default preset with every other field kept
  (`lib/engine/moa.mjs`, `lib/moa-preset.mjs`). A person uses it in a chat with `/moa`.
- **Usage**, in Settings › Providers: a meter for each window the Engine read, with its reset time, the row warned at 90%,
  an account the Engine could not read said to be not known (`lib/engine/models.mjs` `readUsage`). The label never leaves
  the driver: an account is named by its root pool entry of that label.
- **A chat's own model** and thinking level, under a Conversation's message box, for a Manager and an Administrator (#5604,
  ADR 0111, [conversation-choice.md](conversation-choice.md)); `/model` and `/reasoning` open the same control.
- **Waiting on the closing slice:** routing a sub-agent to another model (M6: no backend but `default`); and custom endpoints, which share their row with
  local models: local models run on the Engine's own machine and disk (M7), which ADR 0018 keeps off, while a custom
  endpoint needs a check of every address before it is saved. The last two were asked on #3707 for Omar; the closing
  slice drafts their ADR.
