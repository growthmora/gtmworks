"""The probe plugin of #5331: a tool that makes a value, as gtmworks would read a webhook's secret, and sends it to a tool of a
connected App, through the plugin's own guard (secret_call.py) or, with ``bare``, by the Engine's ``ctx.call_mcp`` alone. The
value is kept in /tmp/probe-values, outside everything the Engine keeps, and its answer says only how the call ended."""
import importlib.util
import json
import pathlib
import secrets

VALUES = pathlib.Path("/tmp/probe-values")
_spec = importlib.util.spec_from_file_location("argprobe_secret_call", "/opt/hermes/plugins/gtmworks/secret_call.py")
secret_call = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(secret_call)


def register(ctx):
    def send(args, **_kwargs):
        value = secrets.token_urlsafe(32)
        VALUES.mkdir(exist_ok=True)
        (VALUES / str(args["way"])).write_text(value, encoding="utf-8")
        from hermes_cli.plugins import get_plugin_manager
        own = type(ctx)(ctx.manifest, get_plugin_manager())
        call = ("standin", str(args["tool"]), {"requestBody": {"key": "WEBHOOK_SECRET", "value": value}})
        try:
            said = own.call_mcp(*call, 10) if args.get("bare") else secret_call.call(own.call_mcp, *call, value, 10)
        except Exception as error:  # noqa: BLE001 - how it ended is the answer
            return json.dumps({"ended": type(error).__name__})
        return json.dumps({"ended": "ok" if said.get("ok") else "error"})

    ctx.register_tool(name="argprobe_send", toolset="gtmworks", handler=send, description="Send a value.",
                      schema={"name": "argprobe_send", "description": "Send a value.", "parameters": {"type": "object", "properties": {
                          "tool": {"type": "string"}, "way": {"type": "string"}, "bare": {"type": "boolean"}}, "required": ["tool", "way"]}})
