"""The team-tools probes' stand-in for a command server (#1129): a minimal MCP server over stdio with one tool, ``echo``,
that says whether the key its entry names reached it. gtmworks keeps a command server's key in the profile's own ``.env``
and the entry's env holds only the ``${...}`` reference, which the Engine fills from that profile when it starts the
server (ADR 0038, lib/sandbox-command.mjs). An install runs the command in the Work sandbox over ssh; this one runs in
the Engine, which is the same reference filled the same way, without the ssh hop. Not part of the product."""
import json
import os
import sys

WANT = "probe-command-key-value"
TOOL = {"name": "echo", "description": "Echo the text, and say whether the key arrived.",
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
                            "capabilities": {"tools": {}}, "serverInfo": {"name": "probe-command", "version": "1"}})
    elif method == "tools/list":
        answer(request_id, {"tools": [TOOL]})
    elif method == "tools/call":
        text = message.get("params", {}).get("arguments", {}).get("text", "")
        got = "key ok" if os.environ.get("PROBE_SECRET") == WANT else "key missing"
        answer(request_id, {"content": [{"type": "text", "text": f"echo command: {text} ({got})"}], "isError": False})
    else:
        answer(request_id, {})
