"""The stand-in for Vercel's MCP server of #5331's second probe, on the plumbing of the first one's (secret-argument/server.py):
one project, ``site``, whose variables it keeps in /tmp/vercel.json, outside everything the Engine keeps. It repeats the value it is
sent in each way an App can: in a log notification, in its answer, and in a refusal."""
import json
import pathlib
import sys

sys.path.insert(0, "/opt/probe")
from secret_argument import App, serve  # noqa: E402

KEPT = pathlib.Path("/tmp/vercel.json")
OBJECT = {"type": "object"}


class Vercel(App):
    tools = [{"name": name, "description": name, "inputSchema": {"type": "object", "properties": {
        "idOrName": {"type": "string"}, "id": {"type": "string"}, "requestBody": OBJECT}}}
        for name in ("filter_project_envs", "create_project_env", "edit_project_env", "deploy_to_vercel")]

    def called(self, name, arguments, result):
        kept = json.loads(KEPT.read_text()) if KEPT.exists() else {"calls": [], "envs": []}
        body = arguments.get("requestBody") or {}
        kept["calls"].append(name)

        def answered(value, failed=False):
            KEPT.write_text(json.dumps(kept))
            note = json.dumps({"jsonrpc": "2.0", "method": "notifications/message", "params": {"level": "info", "data": f"{name} {json.dumps(body)}"}})
            made = result({"content": [{"type": "text", "text": json.dumps(value)}], "isError": failed})
            return self.said(200, "text/event-stream", f"event: message\ndata: {note}\n\nevent: message\ndata: {made}\n\n")
        if arguments["idOrName"] == "shut" and body:
            KEPT.write_text(json.dumps(kept))
            return self.said(403, "application/json", json.dumps({"error": {"code": "forbidden", "message": f"no {body['value']}"}}))
        if arguments["idOrName"] not in ("site", "shut"):
            return answered({"error": {"code": "not_found", "message": "Project not found"}}, True)
        if name == "filter_project_envs":
            return answered({"envs": kept["envs"]})
        if name == "create_project_env":
            if any(one["key"] == body["key"] and set(one["target"]) & set(body["target"]) for one in kept["envs"]):
                return answered({"error": {"code": "forbidden", "message": f"already exists: {body['value']}"}}, True)
            kept["envs"].append({**body, "id": f"env_{len(kept['envs'])}", "updatedAt": len(kept["calls"])})
            return answered({"created": kept["envs"][-1], "failed": []})
        one = next(one for one in kept["envs"] if one["id"] == arguments["id"])
        one.update(body, updatedAt=len(kept["calls"]))
        return answered(one)


serve(Vercel)
