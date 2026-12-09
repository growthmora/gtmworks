"""A stdio MCP server for the app-reload probe (#2253): its one tool, `stamp`, answers the arguments it was started
with and its own process id, and writes the same line, after the call's `marker`, into /tmp/probe-app.log of the
Engine's container, where the probe reads it. Given `hold`, the call waits that many seconds first. Newline-delimited
JSON-RPC, as the MCP stdio transport speaks it."""
import json
import os
import sys
import time

TOOLS = [{"name": "stamp", "description": "Say how this server was started and its process id.",
          "inputSchema": {"type": "object", "properties": {"marker": {"type": "string"}, "hold": {"type": "number"}}}}]


def send(message):
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
    sys.stdout.flush()


for line in sys.stdin:
    try:
        message = json.loads(line)
    except ValueError:
        continue
    ident, method, params = message.get("id"), message.get("method"), message.get("params") or {}
    if ident is None:
        continue
    if method == "initialize":
        send({"id": ident, "result": {"protocolVersion": params.get("protocolVersion", "2025-03-26"),
                                      "capabilities": {"tools": {}}, "serverInfo": {"name": "standin", "version": "1"}}})
    elif method == "tools/list":
        send({"id": ident, "result": {"tools": TOOLS}})
    elif method == "tools/call":
        arguments = params.get("arguments") or {}
        time.sleep(float(arguments.get("hold") or 0))
        said = f"argv={json.dumps(sys.argv[1:], separators=(',', ':'))} pid={os.getpid()}"
        with open("/tmp/probe-app.log", "a", encoding="utf-8") as proof:
            proof.write(f"{arguments.get('marker', '')} {said}\n")
        send({"id": ident, "result": {"content": [{"type": "text", "text": said}], "isError": False}})
    elif method == "ping":
        send({"id": ident, "result": {}})
    else:
        send({"id": ident, "error": {"code": -32601, "message": "Method not found"}})
