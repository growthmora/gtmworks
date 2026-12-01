"""A stdio MCP server for the server-restart probe (#1108): its one tool, `prove`, answers the sha256 of the value it
received under PROBE_KEY when it started, and its own process id, and writes the same line, after the call's `marker`,
into /tmp/probe-proof.log of the Engine's container, where the probe reads it. Given `hold`, the call waits that many
seconds first, so a Run can be kept in the middle of a call. Newline-delimited JSON-RPC, as the MCP stdio transport speaks it."""
import hashlib
import json
import os
import sys
import time

HASH = hashlib.sha256(os.environ.get("PROBE_KEY", "").encode()).hexdigest()
TOOLS = [{"name": "prove", "description": "Say the hash of the key this server started with.",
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
                                      "capabilities": {"tools": {}}, "serverInfo": {"name": "proof", "version": "1"}}})
    elif method == "tools/list":
        send({"id": ident, "result": {"tools": TOOLS}})
    elif method == "tools/call":
        arguments = params.get("arguments") or {}
        time.sleep(float(arguments.get("hold") or 0))
        said = f"key={HASH} pid={os.getpid()}"
        with open("/tmp/probe-proof.log", "a", encoding="utf-8") as proof:
            proof.write(f"{arguments.get('marker', '')} {said}\n")
        send({"id": ident, "result": {"content": [{"type": "text", "text": said}], "isError": False}})
    elif method == "ping":
        send({"id": ident, "result": {}})
    else:
        send({"id": ident, "error": {"code": -32601, "message": "Method not found"}})
