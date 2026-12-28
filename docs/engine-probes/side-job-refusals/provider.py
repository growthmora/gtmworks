"""A stand-in of Anthropic's messages route for the probe of #5481, inside the Engine's own container: it refuses every call as
Anthropic refuses an organization's subscription sign-in, until the file /tmp/provider-works is there, then answers."""
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Route(BaseHTTPRequestHandler):
    def do_POST(self):
        asked = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        works = os.path.exists("/tmp/provider-works")
        message = {"id": "msg_probe", "type": "message", "role": "assistant", "model": asked.get("model"), "stop_reason": "end_turn",
                   "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}}
        if works and asked.get("stream"):
            events = [{"type": "message_start", "message": {**message, "content": [], "stop_reason": None}},
                      {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
                      {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "Earlier turns, summarised."}},
                      {"type": "content_block_stop", "index": 0},
                      {"type": "message_delta", "delta": {"stop_reason": "end_turn", "stop_sequence": None}, "usage": {"output_tokens": 1}},
                      {"type": "message_stop"}]
            kind, body = "text/event-stream", "".join(f"event: {one['type']}\ndata: {json.dumps(one)}\n\n" for one in events).encode()
        else:
            kind = "application/json"
            body = json.dumps({**message, "content": [{"type": "text", "text": "Earlier turns, summarised."}]} if works else {
                "type": "error", "error": {"type": "permission_error", "message": "OAuth authentication is currently not allowed for this organization.",
                                           "details": {"error_code": "oauth_not_allowed_for_organization"}}}).encode()
        self.send_response(200 if works else 403)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


ThreadingHTTPServer(("127.0.0.1", 9099), Route).serve_forever()
