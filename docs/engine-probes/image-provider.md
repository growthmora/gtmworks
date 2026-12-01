# Can an Agent make images with the Company's ChatGPT sign-in? (#1131, spec #1126)

**Yes, once one setting of its profile names the Engine's ChatGPT backend, and nothing new is stored.** On the pinned
Engine, with only gtmworks's plugin enabled, the Engine lists its image backends for a profile and the ChatGPT row is
there whether or not a sign-in exists. The Engine's own picker writes `image_gen.provider: openai-codex` into that
profile and its read-back names the row. The row reports `needs_auth` with no sign-in and `ready` with a test credential,
for every Agent profile, and the Agent's `image_generate` is left out of its execution context until the row is ready.
The plugin's own Agent creation path writes the same setting into the profile it makes, as the worker path does.

Measured on 2026-12-01 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine whose network has no route out. Nothing of
production was touched and no image was requested from a provider: the only credential used is the test token the probe
writes into the root profile's `auth.json`.

Run it again with `sh docs/engine-probes/image-provider/run.sh` (about three minutes, 35 s of it waiting out the Engine's
30-second tool-availability cache). On a rootless Docker run use `STACK_PUBLISH=1 STACK_INTERNAL=0`, and free ports if
another probe is up (`STACK_RUN_PORT`, `STACK_MANAGE_PORT`, `STACK_MODEL_PORT`). The Engine runs with the install's
managed configuration, which enables gtmworks's plugin and nothing else, with the plugin mounted where
`scripts/engine-template.yml` mounts it. `PROBE_KEEP=1` leaves the stack up.

# 1. The questions, and the pass rule written before the run

| # | Question | Passes when |
| --- | --- | --- |
| P1 | Does the Engine list the ChatGPT image backend with only gtmworks's plugin enabled? | The toolset config route lists a row with `post_setup: "openai_codex"`, and no other plugin is enabled. |
| P2 | Does the picker write the setting, and does the read-back name it? | The profile's saved config holds `image_gen.provider: "openai-codex"`, and `active_provider` names the row. |
| P3 | What does the row report with no sign-in? | `needs_auth`; `image_generate` is not in the Run's execution context and `tool_search` names no image tool. |
| P4 | What does it report with a test credential? | `ready` for every Agent profile; `tool_search` names `image_generate` (source `image_gen`); no image is requested. |
| P5 | Is the setting per profile, as the Engine's profile model is? | Each Agent's saved config holds its own value after the picker writes it, and each read-back names the row. |
| P6 | Does the plugin's own make tool give a new Agent the setting? | A marked Owner's session's `gtmworks_make_agent` makes a profile whose saved config holds the main Agent's `image_gen.provider`. |

# 2. What the Engine answered

| # | Answer |
| --- | --- |
| P1 | **Yes.** `GET /api/tools/toolsets/image_gen/config?profile=ag-…` lists `OpenAI (Codex auth)` with `post_setup: "openai_codex"`, `status: "needs_auth"`, and `active_provider: null` before a choice. The managed configuration `scripts/engine-managed.yml` has `plugins.enabled: [gtmworks]` and `plugins.disabled: []`; the image backend is one of the Engine's bundled plugins and is listed under that configuration. |
| P2 | **Yes, for both profiles.** `PUT /api/tools/toolsets/image_gen/provider?profile=ag-…` with `{"provider":"OpenAI (Codex auth)"}` answers 200, and each profile's own `config.yaml` then holds `image_gen: {provider: openai-codex}`. Each profile's config read answers `active_provider: "OpenAI (Codex auth)"`, so the screen shows the row the Engine kept, not a name gtmworks invented. |
| P3 | **`needs_auth`, and the tool is not offered.** The row reports `needs_auth`; `tool_call image_generate` answers `'image_generate' is not available in this execution context. Don't retry it…`; `tool_search` has no image tool. The same answers hold before any setting is written. The setting alone does not make the tool runnable. |
| P4 | **`ready`, and the tool is offered.** With the test credential in the root profile's `auth.json`, both Agent profiles read the row `ready` and both name the picked row active. `tool_search image_generate` then answers with the tool's own entry (`source: "plugin"`, `source_name: "image_gen"`). No image is requested. |
| P5 | **Yes.** Each profile holds its own `image_gen.provider`, read back by the same picker; the second profile reads `ready` with the same root sign-in (the Engine lends the root's credential to a profile with none of its own). |
| P6 | **Yes.** A marked Owner's session calls `gtmworks_make_agent` through the plugin; the profile it makes has `image_gen.provider: openai-codex` in its own `config.yaml`, copied from the main Agent's profile (`_same_tools`). |

One timing fact the record keeps: the Engine caches a tool-availability probe for 30 s (`tools/registry.py`
`_CHECK_FN_TTL_SECONDS`). A Run that starts within 30 s of the credential arriving can still report the old answer; the
next turn after that does not, and no restart is needed. The probe waits 35 s so the difference cannot be mistaken for a
product fault.

# 3. The source behind each answer

All paths are in the pinned image, under `/opt/hermes`.

- **The setting.** `image_gen.provider` is read by `_read_configured_image_provider()` and `_plugin_provider_name()`
  (`tools/image_generation_tool.py`), and the selected plugin must be available for
  `check_image_generation_requirements()` to return true. The ChatGPT backend is
  `plugins/image_gen/openai-codex/` with `provider_id = "openai-codex"`; its `is_available()` is a stored Codex/ChatGPT
  token (`agent/auxiliary_client.py` `_resolve_codex_credential_and_base`), and its `get_setup_schema()` carries
  `post_setup: "openai_codex"` with no env vars.
- **The picker and the read-back.** `hermes_cli/web_routers/tools.py` serves
  `GET /api/tools/toolsets/image_gen/config` (the rows, their `status`, and `active_provider`) and
  `PUT /api/tools/toolsets/image_gen/provider` (`apply_provider_selection`: the row's plugin name is written into
  `image_gen.provider`; the route answers the row it selected). The row's readiness is
  `provider_readiness_status` (`hermes_cli/tools_config_providers.py`), which for `post_setup: "openai_codex"` is
  `_codex_credentials_present()` — the same credential check the tool's `is_available()` makes.
- **The tool's availability.** `image_generate` is deferred by default (`hermes_cli/config_defaults.py`
  `tools.tool_search.defer` names it), so a Run's initial tool list never carries it; it is reached through `tool_search`
  / `tool_call`. The deferred catalog and the execution context both use the registered `check_fn`, which is
  `check_image_generation_requirements()`. The 30-second verdict cache is `tools/registry.py`.
- **The plugin's creation path.** The plugin's `make_agent` creates the profile and `_same_tools` (`lib/engine/gtmworks-plugin/__init__.py`) copies the main Agent's `image_gen.provider` into it, as it copies the model, the fallback chain and the write approvals. The probe marks a session with the plugin's own `marks` and calls `make_agent` in the Engine's Python, then reads the new profile's saved config.
- **The root credential.** A profile with no credential of its own falls back to the global root `auth.json` per provider
  (`hermes_cli/auth.py` `_load_provider_state_with_source`, `_global_auth_file_path`), which is why one test credential in
  `/opt/data/auth.json` makes every Agent profile ready.
