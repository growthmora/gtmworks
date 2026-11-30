# Does a Run that names no model use the profile's own model? (#1095)

**Yes, read in the Engine's code and not run.** The pinned Engine is
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins; all paths below are in that image under `/opt/hermes`.

A Run started on `/p/<profile>/v1/runs` with no `provider` and no `model` in its body:

1. **Names no model.** `_request_agent_overrides` copies `model` and `provider` from the body only when they are there
   (`gateway/platforms/api_server.py:269-292`); with neither, the overrides hold no `requested_model` and no
   `requested_provider`. The runs handler passes those absent overrides to the launch (`gateway/platforms/api_server_runs.py:802-807`
   and `:870`).
2. **Falls through to the profile's configured model.** `_create_agent` starts from
   `runtime_kwargs.pop("model", None) or _resolve_gateway_model()` (`api_server.py:2205`), then
   `_select_agent_runtime` keeps it: with no request model, no route and no session model, `effective_model` is that same
   `model` (`api_server.py:2109-2160`, the assignment at `:2154`).
3. **That model is the profile's own.** `_resolve_gateway_model` reads `model.default` (or `model.model`) from
   `config.yaml` (`gateway/run.py:2889-2897`), and `_load_gateway_config` reads `_gateway_config_home()/config.yaml`
   (`gateway/run.py:2871-2883`). A request under `/p/<profile>/` enters that profile's runtime scope, which sets the
   Hermes home override (`api_server.py:1506-1520`, `gateway/run.py:1795-1807`), so the `config.yaml` read is the
   Agent's profile's own, not the Engine's root profile.

So a Conversation's Run carries no model after #1095, and the Engine answers it on the Agent profile's own model, the
model set in the Agent's settings. A Run that names a model still uses it for that Run alone (the same precedence chain),
which is the capability gtmworks no longer uses for a Conversation.
