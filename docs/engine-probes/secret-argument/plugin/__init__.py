"""The probe plugin of #5331: a tool that makes a value, as gtmworks would read a webhook's secret, and sends it to a tool of a
connected App with the Engine's ``ctx.call_mcp``. The value is kept in /tmp/probe-values, outside everything the Engine keeps,
and its answer says only how the call ended."""
import json
import pathlib
import secrets

VALUES = pathlib.Path("/tmp/probe-values")


def register(ctx):
    def send(args, **_kwargs):
        value = secrets.token_urlsafe(32)
        VALUES.mkdir(exist_ok=True)
        (VALUES / str(args["way"])).write_text(value, encoding="utf-8")
        from hermes_cli.plugins import get_plugin_manager
        own = type(ctx)(ctx.manifest, get_plugin_manager())
        try:
            said = own.call_mcp("standin", str(args["tool"]), {"requestBody": {"key": "WEBHOOK_SECRET", "value": value}}, 10)
        except Exception as error:  # noqa: BLE001 - how it ended is the answer
            return json.dumps({"ended": type(error).__name__})
        return json.dumps({"ended": "ok" if said.get("ok") else "error"})

    ctx.register_tool(name="argprobe_send", toolset="gtmworks", handler=send, description="Send a value.",
                      schema={"name": "argprobe_send", "description": "Send a value.", "parameters": {"type": "object", "properties": {
                          "tool": {"type": "string"}, "way": {"type": "string"}}, "required": ["tool", "way"]}})
