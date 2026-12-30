"""The stand-in App of #4198's probe, a stdio MCP server: `whose` answers the argument it was started with, `big` more
text than the Engine's plugin envelope keeps, `broken` an error of its own, `write` counts as a tool that changes things.
Every call is written to /tmp/probe-app-read.log in the Engine's container."""
import json
import sys

READ, WRITE = {"readOnlyHint": True}, {"readOnlyHint": False, "destructiveHint": True}
TOOLS = [{"name": name, "description": name, "inputSchema": {"type": "object", "properties": {}}, "annotations": hint}
         for name, hint in (("whose", READ), ("big", READ), ("bigger", READ), ("broken", READ), ("write", WRITE))]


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
        name = params.get("name")
        with open("/tmp/probe-app-read.log", "a", encoding="utf-8") as proof:
            proof.write(f"{sys.argv[1]} {name}\n")
        text = {"whose": json.dumps({"owner": sys.argv[1]}), "big": "x" * 70000, "bigger": "x" * 120000}.get(name, f"{name} said no")
        send({"id": ident, "result": {"content": [{"type": "text", "text": text}], "isError": name == "broken"}})
    elif method == "ping":
        send({"id": ident, "result": {}})
    else:
        send({"id": ident, "error": {"code": -32601, "message": "Method not found"}})
