"""The probe plugin of #5940: one HTTP route on the gateway's own listener that calls a tool of an App a profile holds, by the
App's own name, on no allowlist and with no model, through the handler the Engine itself calls that tool with; and says what
the Engine holds of the maker's read-only mark. Beside it, what ``ctx.call_mcp`` answers for the same call."""
import asyncio
import json


def register(ctx):
    def wire(app, adapter):
        from aiohttp import web

        async def call(request):
            refused = adapter._check_auth(request)
            if refused is not None:
                return refused
            asked = await request.json()
            from gateway.run import _async_profile_runtime_scope
            from hermes_cli.plugins import get_plugin_manager
            from hermes_cli.profiles import get_profile_dir
            from tools.mcp.models import _resolve_server_key, get_runtime_store
            from tools.mcp.schema import mcp_prefixed_tool_name
            from tools.registry import registry
            server, tool, arguments = asked["server"], asked["tool"], asked.get("arguments")
            async with _async_profile_runtime_scope(get_profile_dir(asked["profile"])):
                marks = get_runtime_store().tool_read_only_hints.get(_resolve_server_key(server))
                entry = registry.get_entry(mcp_prefixed_tool_name(server, tool))
                said = {"known": marks is not None, "reads": None if marks is None else marks.get(tool), "handler": entry is not None}
                if entry is not None and arguments is not None:
                    raw = await asyncio.to_thread(entry.handler, arguments)
                    said["raw"] = raw if isinstance(raw, str) else type(raw).__name__
                try:
                    if arguments is None:
                        return web.json_response(said)
                    own = type(ctx)(ctx.manifest, get_plugin_manager())
                    said["call_mcp"] = await asyncio.to_thread(own.call_mcp, server, tool, arguments, 10)
                except PermissionError as error:
                    said["call_mcp"] = str(error)[:60]
            return web.json_response(said, dumps=lambda body: json.dumps(body, default=str))

        app.router.add_post("/savedfigure", call)

    ctx.register_platform_handler("api_server", wire)
