# What keys do the Engine's tools use, and can it say which tools can run? (#1132, spec #1126)

**The Engine lists its tools' keys for a profile, and a key written into a profile is read by its tool at the next Run
with no restart, in that profile only. No route answers, for a profile, whether image generation, web search, video or X
search can run now:** the Engine's backend matrix reads a backend `ready` that the Run is not offered, so gtmworks shows
whether each key is set and nothing more (the ticket's fallback).

Measured on 2026-12-01 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine whose network has no route out, with the
install's managed configuration (`scripts/engine-managed.yml`). Every key is a test value; no tool is called and no
provider is reached: what a Run is offered is read from the Engine's own tool bridge (`tool_search`, which names a
deferred tool only when its availability check passes) and from the tool list the model request carries.

Run it again with `sh docs/engine-probes/tool-keys/run.sh` (about twelve minutes: each case waits out the Engine's
30-second availability cache, twice where its 60-second grace applies). `PROBE_KEEP=1` leaves the stack up; on a rootless
Docker run use `STACK_PUBLISH=1 STACK_INTERNAL=0`. An answer other than the one below exits non-zero with the Engine's
answer.

# 1. The questions, and the pass rule written before the run

| # | Question | Passes when |
| --- | --- | --- |
| K1 | What does the keys list return for a profile, and which entries are tools' keys? | `GET /api/env?profile=` lists rows by category; the rows of category `tool` that are secret (`is_password`), shown in the Engine's own checklist (not `advanced`), owned by no messaging card (`channel_managed`) and by no Provider are the tools' keys, each with its words and tools; FAL's names `image_generate` and `video_generate`; X search's key is a Provider row; a set key reads `is_set` with a redacted preview only. |
| K2 | Is a key written in a profile read by its tool at the next Run, with no restart? | With `FAL_KEY` written into one profile through `PUT /api/env`, that profile's next Run past the cache is offered `image_generate` and `video_generate`, and another profile's is not; removed, a later Run is not. |
| K3 | Does a route answer, for a profile, whether image generation, web search, video and X search can run? | Recorded either way: the matrix `GET /api/tools/toolsets/<name>/config?profile=` is read beside what the Run is offered, with no key and with each key alone. |

# 2. What the Engine answered

| # | Answer |
| --- | --- |
| K1 | **405 rows**: 95 `provider`, 37 `tool`, 3 `skill`, 266 `messaging`, 4 `setting`. **23 are tools' keys**: `EXA_API_KEY`, `PARALLEL_API_KEY`, `FIRECRAWL_API_KEY`, `TAVILY_API_KEY`, `PERPLEXITY_API_KEY`, `KEENABLE_API_KEY`, `BRAVE_SEARCH_API_KEY` (web search), `BROWSERBASE_API_KEY`, `BROWSER_USE_API_KEY` (cloud browser), `FAL_KEY` (image and video), `KREA_API_KEY` (image), `VOICE_TOOLS_OPENAI_KEY`, `ELEVENLABS_API_KEY` (speech: Settings → Voice holds them), `MISTRAL_API_KEY`, `PORCUPINE_ACCESS_KEY`, `GITHUB_TOKEN`, `HONCHO_API_KEY`, `HINDSIGHT_API_KEY`, `SUPERMEMORY_API_KEY`, `MEM0_API_KEY`, `RETAINDB_API_KEY`, `BRV_API_KEY`, `OPENVIKING_API_KEY`. Each carries its `description`, `url` (all but OpenViking's) and `tools` (none for Mistral, Porcupine and GitHub). The other 14 `tool` rows are addresses or settings (`password: false`) or `advanced` (`TOOL_GATEWAY_USER_TOKEN`). **X search's key, `XAI_API_KEY`, is a Provider row** (`category: provider`, `provider: xai`): it is the Provider screen's. A set key reads `is_set: true` and `redacted_value: "«redacted:prob...6789»"`, never the value. |
| K2 | **Yes, at the next Run, in that profile only.** With no key the Run is offered `web_search` alone of the four. With `FAL_KEY` written into one profile its next Run, with no restart, is offered `image_generate` and `video_generate`; the other profile's is not. **A removal reaches the tool a minute later**: a Run 35 s after it is still offered both, as the Engine serves the last good verdict for 60 s after a success (`tools/registry.py` `_CHECK_FN_FAILURE_GRACE_SECONDS`), and a Run 70 s after it is not. |
| K3 | **No route answers it.** The matrix agrees with the Run with no key and with `FAL_KEY`, and not otherwise: with `KREA_API_KEY` alone it reads the Krea image row `ready` and the Run is not offered `image_generate` (no backend is chosen, and only FAL is used unchosen); with `XAI_API_KEY` alone it reads the xAI image row `ready` and the Run is not offered `image_generate`, while video and X search are. `GET /api/tools/toolsets` reads `configured: true` for every toolset with no key at all. The Run's own availability check (`check_fn`) is answered by no route. |

# 3. The source behind each answer

All paths are in the pinned image, under `/opt/hermes`.

- **The keys list.** `hermes_cli/web_routers/config_env.py` `_get_env_vars_sync` builds a row for every entry of
  `OPTIONAL_ENV_VARS` (`hermes_cli/config_defaults.py`, its `_tool(...)` entries: description, prompt, url, `tools`) and
  of the provider catalog, each with `is_set`, `redacted_value`, `category`, `is_password`, `advanced`, `channel_managed`
  and `provider`. A Provider's rows carry `provider`; a messaging card's carry `channel_managed`.
- **A key in a profile.** `PUT /api/env?profile=` writes the profile's own `.env`; a Run reads it in that profile's secret
  scope (`agent/secret_scope.py`), so another profile never reads it. The tool's availability check runs per profile
  (`tools/registry.py` `check_fn_cache_scope`) and its verdict is cached 30 s (`_CHECK_FN_TTL_SECONDS`), with a failure
  inside 60 s of a success served as the success (`_CHECK_FN_FAILURE_GRACE_SECONDS`).
- **Why the matrix is not the answer.** `GET /api/tools/toolsets/<name>/config` (`hermes_cli/web_routers/tools.py`)
  reports each backend row's readiness (`provider_readiness_status`, `hermes_cli/tools_config_providers.py`): its keys
  are set. Whether the tool runs is `check_image_generation_requirements` (`tools/image_generation_tool.py`): FAL with its
  key, or else only the backend `image_gen.provider` names. A key for any other backend reads `ready` and runs nothing
  until it is chosen. `GET /api/tools/toolsets` reports `configured` from `_toolset_has_keys`, which a keyless row (the
  ChatGPT image row, keyless web backends) makes true.

# 4. The run

The probe's own lines, without the one it prints for each tool's key (its name, words, link and tools, the rows K1
names).

```
engine nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
tool-keys: the keys list of a profile has 405 entries by category: {"provider":95,"tool":37,"skill":3,"messaging":266,"setting":4}
tool-keys: 23 are tools' keys: EXA_API_KEY PARALLEL_API_KEY FIRECRAWL_API_KEY TAVILY_API_KEY PERPLEXITY_API_KEY KEENABLE_API_KEY BRAVE_SEARCH_API_KEY BROWSERBASE_API_KEY BROWSER_USE_API_KEY FAL_KEY KREA_API_KEY VOICE_TOOLS_OPENAI_KEY ELEVENLABS_API_KEY MISTRAL_API_KEY PORCUPINE_ACCESS_KEY GITHUB_TOKEN HONCHO_API_KEY HINDSIGHT_API_KEY SUPERMEMORY_API_KEY MEM0_API_KEY RETAINDB_API_KEY BRV_API_KEY OPENVIKING_API_KEY
tool-keys: X search's key, XAI_API_KEY, is a Provider row (category provider, provider xai): it is the Provider screen's
tool-keys: a set key reads is_set true and a redacted preview "«redacted:prob...6789»" (the driver drops it)
tool-keys: with no key, the next Run is offered web_search
tool-keys: with FAL_KEY written into ag-0000000000000000000000000011320 its next Run, with no restart, is offered image_generate, video_generate, web_search ; the other profile's is offered web_search
tool-keys: with FAL_KEY removed, a Run 35 s later is still offered image_generate, video_generate, web_search (the Engine's 60 s grace after a success), and a Run 70 s later web_search
tool-keys: with none: the Run is offered web_search ; the matrix reads {"image_gen":{"active":null,"ready":[]},"web":{"active":null,"ready":["Exa · Free (keyless)","Keenable · Free (keyless)","Parallel · Free (keyless)"]},"video_gen":{"active":null,"ready":[]},"x_search":{"active":null,"ready":[]}}
tool-keys: with FAL_KEY: the Run is offered image_generate, video_generate, web_search ; the matrix reads {"image_gen":{"active":null,"ready":["FAL.ai"]},"web":{"active":null,"ready":["Exa · Free (keyless)","Keenable · Free (keyless)","Parallel · Free (keyless)"]},"video_gen":{"active":null,"ready":["FAL"]},"x_search":{"active":null,"ready":[]}}
tool-keys: with KREA_API_KEY: the Run is offered web_search ; the matrix reads {"image_gen":{"active":null,"ready":["Krea"]},"web":{"active":null,"ready":["Exa · Free (keyless)","Keenable · Free (keyless)","Parallel · Free (keyless)"]},"video_gen":{"active":null,"ready":[]},"x_search":{"active":null,"ready":[]}}
tool-keys: with XAI_API_KEY: the Run is offered video_generate, web_search, x_search ; the matrix reads {"image_gen":{"active":null,"ready":["xAI Grok Imagine (image)"]},"web":{"active":null,"ready":["Exa · Free (keyless)","Keenable · Free (keyless)","Parallel · Free (keyless)","xAI Web Search (Grok)"]},"video_gen":{"active":null,"ready":["xAI Grok Imagine"]},"x_search":{"active":null,"ready":["xAI Grok OAuth (SuperGrok / Premium+)","xAI API key"]}}
tool-keys: the matrix and the Run disagree: KREA_API_KEY: image_gen reads ready and the Run is not offered image_generate; XAI_API_KEY: image_gen reads ready and the Run is not offered image_generate
tool-keys: VERDICT: no route of the pinned Engine answers, for a profile, whether these tools can run; the screen shows whether each key is set
```
