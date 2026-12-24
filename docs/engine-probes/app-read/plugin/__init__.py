"""The probe plugin of #4198: one HTTP route on the gateway's own listener (the Run API's), added through the Engine's
``register_platform_handler``, that calls a tool of a profile's connected App with ``ctx.call_mcp`` and answers its
envelope. No model, no session, no Run."""
import asyncio


def register(ctx):
    def wire(app, adapter):
        from aiohttp import web

        async def call(request):
            refused = adapter._check_auth(request)
            if refused is not None:
                return refused
            asked = await request.json()
            from gateway.run import _async_profile_runtime_scope
            from hermes_cli.profiles import get_profile_dir
            async with _async_profile_runtime_scope(get_profile_dir(asked["profile"])):
                try:
                    # In v1 a context calls the Apps of the profile it was made for, so the asked profile's own is used.
                    from hermes_cli.plugins import get_plugin_manager
                    own = type(ctx)(ctx.manifest, get_plugin_manager())
                    answer = await asyncio.to_thread(own.call_mcp, asked["server"], asked["tool"], asked.get("arguments"), 10)
                except PermissionError as error:
                    answer = {"refused": str(error)}
            return web.json_response(answer)

        app.router.add_post("/appread", call)

    ctx.register_platform_handler("api_server", wire)
