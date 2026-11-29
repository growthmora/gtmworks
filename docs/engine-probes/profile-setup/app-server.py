"""Probe of gtmworks #1039: an App of one Agent's own, a minimal MCP server over stdio with one tool, ``probe_app_echo``.
The probe adds it to one profile's ``mcp_servers`` through the Engine's own route (POST /api/mcp/servers) and runs it
with the Engine's own Python, so it needs no network. Not part of the product."""
import json
import sys

TOOL = {"name": "probe_app_echo", "description": "Echo the text back.",
        "inputSchema": {"type": "object", "properties": {"text": {"type": "string"}}, "required": ["text"]}}


def answer(request_id, result):
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": request_id, "result": result}) + "\n")
    sys.stdout.flush()


for line in sys.stdin:
    try:
        message = json.loads(line)
    except ValueError:
        continue
    method, request_id = message.get("method"), message.get("id")
    if request_id is None:
        continue
    if method == "initialize":
        answer(request_id, {"protocolVersion": message.get("params", {}).get("protocolVersion", "2024-11-05"),
                            "capabilities": {"tools": {}}, "serverInfo": {"name": "probe-app", "version": "1"}})
    elif method == "tools/list":
        answer(request_id, {"tools": [TOOL]})
    elif method == "tools/call":
        text = message.get("params", {}).get("arguments", {}).get("text", "")
        answer(request_id, {"content": [{"type": "text", "text": f"app echo: {text}"}], "isError": False})
    else:
        answer(request_id, {})
