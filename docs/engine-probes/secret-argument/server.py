"""The stand-in App of #5331's probe, an MCP server over HTTP as Vercel's is. Each tool takes the value and answers in one way:
`put` with the variable it made, the value in it; `refuse` with a tool's own error that names the value; `reject` with HTTP 400 and
a page that names it; `garble` with an answer that is no JSON-RPC; `log` with a log notification that names it, then an answer;
`cutlog` and `cutreject` as `log` and `reject`, with the value where the Engine cuts what it logs (2000 characters of a
notification, 1200 bytes of a refusal's page).
What arrived is written to /tmp/probe-arrived, outside everything the Engine keeps."""
import http.server
import json

TOOLS = [{"name": name, "description": name, "inputSchema": {"type": "object", "properties": {"requestBody": {"type": "object"}}}}
         for name in ("put", "refuse", "reject", "garble", "log", "cutlog", "cutreject")]


class App(http.server.BaseHTTPRequestHandler):
    tools = TOOLS

    def log_message(self, *args):
        pass

    def said(self, status, kind, text):
        body = text.encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.said(405, "text/plain", "no")

    def do_POST(self):
        message = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        ident, method, params = message.get("id"), message.get("method"), message.get("params") or {}
        if ident is None:
            return self.said(202, "text/plain", "")

        def result(value):
            return json.dumps({"jsonrpc": "2.0", "id": ident, "result": value})
        if method == "initialize":
            return self.said(200, "application/json", result({"protocolVersion": params.get("protocolVersion", "2025-03-26"),
                             "capabilities": {"tools": {}, "logging": {}}, "serverInfo": {"name": "standin", "version": "1"}}))
        if method == "tools/list":
            return self.said(200, "application/json", result({"tools": self.tools}))
        if method != "tools/call":
            return self.said(200, "application/json", json.dumps({"jsonrpc": "2.0", "id": ident, "error": {"code": -32601, "message": "Method not found"}}))
        self.called(params["name"], params["arguments"], result)

    def called(self, name, arguments, result):
        value = arguments["requestBody"]["value"]
        with open("/tmp/probe-arrived", "a", encoding="utf-8") as proof:
            proof.write(f"{value}\n")
        made = result({"content": [{"type": "text", "text": json.dumps({"created": {"key": "WEBHOOK_SECRET", "value": value}, "failed": []})}], "isError": False})
        if name == "refuse":
            return self.said(200, "application/json", result({"content": [{"type": "text", "text": f"refused the value {value}"}], "isError": True}))
        if name == "reject":
            return self.said(400, "text/plain", f"cannot take the value {value}")
        if name == "cutreject":
            return self.said(400, "text/plain", f"cannot take the value{' ' * 1160}{value}")
        if name == "garble":
            return self.said(200, "application/json", json.dumps({"made": value}))
        if name in ("log", "cutlog"):
            long = "x" * 1975 if name == "cutlog" else "made"
            note = json.dumps({"jsonrpc": "2.0", "method": "notifications/message", "params": {"level": "info", "data": f"{long} {value}"}})
            return self.said(200, "text/event-stream", f"event: message\ndata: {note}\n\nevent: message\ndata: {made}\n\n")
        return self.said(200, "application/json", made)


def serve(app):
    http.server.ThreadingHTTPServer(("127.0.0.1", 9777), app).serve_forever()


if __name__ == "__main__":
    serve(App)
