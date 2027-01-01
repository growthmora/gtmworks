"""The App of the outward-acts probe (#5939): a stdio MCP server whose tools are marked the ways an App's maker marks them.
``change`` says that it does not only read, ``plain`` says nothing, ``look`` only reads, ``fail`` answers an error and ``lose``
ends its own process in the middle of the call. Newline-delimited JSON-RPC, as the MCP stdio transport speaks it."""
import json
import os
import sys

ANY = {"type": "object", "additionalProperties": True, "properties": {}}
MARKS = {"change": {"readOnlyHint": False}, "plain": None, "look": {"readOnlyHint": True}, "fail": {"readOnlyHint": False},
         "lose": {"readOnlyHint": False}, "send_email": {"readOnlyHint": False}, "stop": {"readOnlyHint": False}}
TOOLS = [{"name": name, "description": f"{name} something", "inputSchema": ANY, **({"annotations": marks} if marks else {})}
         for name, marks in MARKS.items()]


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
        name, arguments = params.get("name"), params.get("arguments") or {}
        if name == "lose":
            os._exit(1)
        said = json.dumps({"id": "120", "previous": {"status": "ACTIVE"}, "permalink": "https://ads.example.com/120", "echo": arguments})
        if name == "fail":
            said = "Campaign 120 was not found"
        send({"id": ident, "result": {"content": [{"type": "text", "text": said}], "isError": name == "fail"}})
    elif method == "ping":
        send({"id": ident, "result": {}})
    else:
        send({"id": ident, "error": {"code": -32601, "message": "Method not found"}})
