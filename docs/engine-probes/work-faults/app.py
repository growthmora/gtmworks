"""The stand-in Apps of #4440's probe: with no argument a stdio MCP server, which does not start while /tmp/probe-app-off is
there; with a port, the same one over HTTP, which answers 401 while /tmp/probe-http-off is there."""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def said(message):
    method, params = message.get("method"), message.get("params") or {}
    if method == "initialize":
        return {"protocolVersion": params.get("protocolVersion", "2025-03-26"), "capabilities": {"tools": {}},
                "serverInfo": {"name": "standin", "version": "1"}}
    if method == "tools/list":
        return {"tools": [{"name": "look", "description": "look", "inputSchema": {"type": "object", "properties": {}}}]}
    return {}


class Http(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def answer(self, status, body=b""):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.answer(405)

    do_DELETE = do_GET

    def do_POST(self):
        message = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if os.path.exists("/tmp/probe-http-off"):
            return self.answer(401)
        if message.get("id") is None:
            return self.answer(202)
        self.answer(200, json.dumps({"jsonrpc": "2.0", "id": message["id"], "result": said(message)}).encode())

    def log_message(self, *_args):
        pass


if len(sys.argv) > 1:
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Http).serve_forever()
if os.path.exists("/tmp/probe-app-off"):
    sys.exit(1)
for line in sys.stdin:
    message = json.loads(line)
    if message.get("id") is not None:
        sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": message["id"], "result": said(message)}) + "\n")
        sys.stdout.flush()
