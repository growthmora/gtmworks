"""Names of the Engine this plugin leans on that live in another module since Hermes v1.0 (docs/engine-probes/engine-v1.1.0.md).

Each is asked for by its name and the places it can be in, the pinned release's first and the release before it after, so the
plugin a new release of gtmworks brings loads on either Engine: an update cut off halfway leaves an old Engine that starts
again beside the new plugin (scripts/engine-template.yml mounts one package for every Engine). The older place goes with the
first pin bump after no install can be on v0.23.0 any more."""
from __future__ import annotations

import importlib


def name(wanted: str, *places: str):
    """``wanted`` of the first of these modules that has it. An AttributeError names it when none does, as an import would."""
    for place in places:
        try:
            module = importlib.import_module(place)
        except ModuleNotFoundError as missing:
            # Only the place itself may be missing: a module that is there and lacks one of its own is a fault to see.
            if missing.name is None or not (place == missing.name or place.startswith(missing.name + ".")):
                raise
            continue
        if hasattr(module, wanted):
            return getattr(module, wanted)
    raise AttributeError(f"the Engine has no {wanted} in {' or '.join(places)}")


class _Runtime:
    """What the Engine holds of this process's App connections, by the names this plugin reads: one typed store in the
    pinned release (tools/mcp/models.py ``MCPRuntimeStore``), and the globals of tools/mcp_tool_common.py ``_core`` before."""

    def __init__(self, lock, servers, connecting, scope_keys):
        self.lock, self.servers, self.connecting, self.scope_keys = lock, servers, connecting, scope_keys


def app_runtime() -> _Runtime:
    try:
        from tools.mcp.models import get_runtime_store
    except ModuleNotFoundError:
        from tools.mcp_tool_common import _core
        return _Runtime(_core._lock, _core._servers, _core._server_connecting, _core._server_scope_keys)
    store = get_runtime_store()
    return _Runtime(store.lock, store.servers, store.connecting, store.scope_keys)


def app_scope():
    """The scope the profile the caller entered keys its App connections by."""
    try:
        from tools.mcp.models import _mcp_registry_scope
    except ModuleNotFoundError:
        from tools.mcp_tool_common import _core
        return _core._mcp_registry_scope()
    return _mcp_registry_scope()


def config_lock():
    """The one lock the Engine's routes change a profile's settings under."""
    try:
        from hermes_cli.config_backend import CONFIG_MUTATION_LOCK
    except ImportError:
        from hermes_cli.web_routers._common import _CONFIG_MUTATION_LOCK
        return _CONFIG_MUTATION_LOCK
    return CONFIG_MUTATION_LOCK


def prompt_room() -> tuple[int, int]:
    """The most characters one section of a plugin's may have in a prompt, and all of them together. v1 has one limit, by the
    size of the model's window: what a session of no known window gets is the least of any."""
    from hermes_cli import plugins_dispatch
    if hasattr(plugins_dispatch, "system_prompt_sections_limit"):
        most = plugins_dispatch.system_prompt_sections_limit(None)
        return most, most
    return plugins_dispatch.MAX_SYSTEM_PROMPT_SECTION_CHARS, plugins_dispatch.MAX_SYSTEM_PROMPT_SECTIONS_TOTAL_CHARS


def app_call(ctx):
    """The Engine's ``call_mcp`` for the profile the caller is in. v1 makes a plugin's call in the home its context was made
    for, whichever profile's scope it is called in (hermes_cli/plugins_context.py ``call_mcp``), and the routes and looks of
    this plugin run in the one gateway for every profile, on the context of the Engine's own."""
    if not hasattr(ctx, "_manager"):
        return ctx.call_mcp

    def call(*args, **kwargs):
        from hermes_cli.plugins import get_plugin_manager
        return type(ctx)(ctx.manifest, get_plugin_manager()).call_mcp(*args, **kwargs)
    return call


def sign_in_home(place, home) -> str:
    """The home a sign-in's flow says it is of. v1 shows a flow to the profile that asks for its own alone
    (hermes_cli/web_routers/mcp.py ``_lookup_mcp_oauth_flow``), and runs its worker in a folder named beside it; before, the
    flow's home was the folder the worker ran in."""
    return str(home if _worker_takes_a_folder() else place)


def _worker_takes_a_folder() -> bool:
    try:
        import tools.mcp.auth.flows  # noqa: F401 - v1's own place for it
    except ModuleNotFoundError:
        return False
    return True


def run_sign_in(flow, place, cfg: dict) -> None:
    """The Engine's own worker of a sign-in, in the folder ``place``."""
    if _worker_takes_a_folder():
        from tools.connectors.mcp_oauth import run_worker
        run_worker(str(place), flow.server_name, cfg, False, flow=flow)
        return
    from hermes_cli.web_server_mcp import _run_dashboard_mcp_oauth
    _run_dashboard_mcp_oauth(flow, cfg)
