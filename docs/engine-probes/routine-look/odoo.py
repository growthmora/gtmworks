"""A stand-in of mcp-server-odoo 0.9.0 for #4204's probe, over stdio: `list_models`, `get_fields` and `search_records` in the
shapes read in that release's own code (tools.py, schemas.py), over the rows of /tmp/probe-odoo.json, which the probe
writes: ``{"<kind>": [[id, name, changed], ...], "fault": ["<kind>", ...]}``. A kind under `fault` answers with an error.
`create_record` is there to be seen never called. Every call is written to /tmp/probe-odoo.log."""
import json
import sys

READ = {"readOnlyHint": True, "destructiveHint": False}
TOOLS = [{"name": name, "description": name, "inputSchema": {"type": "object", "properties": {}}, "annotations": hint}
         for name, hint in (("search_records", READ), ("list_models", READ), ("get_fields", READ), ("create_record", {"readOnlyHint": False}))]


def state():
    with open("/tmp/probe-odoo.json", encoding="utf-8") as kept:
        return json.load(kept)


def holds(row, leaf):
    field, sign, value = leaf
    held = {"id": row[0], "write_date": row[2]}[field]
    return {"!=": lambda: held != value, ">=": lambda: held >= value, ">": lambda: held > value, "not in": lambda: held not in value,
            "in": lambda: held in value}[sign]()


def matches(row, domain):
    rest, said = list(domain), True

    def term():
        one = rest.pop(0)
        if one in ("|", "&"):
            a, b = term(), term()
            return (a or b) if one == "|" else (a and b)
        return holds(row, one)

    while rest:
        said = term() and said
    return said


def answer(name, asked):
    now = state()
    if name == "list_models":
        rows = [{"model": kind, "name": kind.title().replace(".", " "), "operations": None} for kind in now if kind != "fault"]
        return {"models": rows, "yolo_mode": None, "total": len(rows), "total_available": len(rows), "note": None, "error": None}
    if name == "get_fields":
        return {"model": asked["model"], "fields": [{"name": "name", "type": "char", "string": "Reference"}], "total": 1}
    if name != "search_records" or asked["model"] in now.get("fault", []):
        raise RuntimeError("Connection error: Odoo is down for maintenance")
    rows = sorted((row for row in now[asked["model"]] if matches(row, asked["domain"])), key=lambda row: (row[2], row[0]), reverse="desc" in asked["order"])
    page = [{"id": row[0], "display_name": row[1], "create_date": row[2].replace(" ", "T") + "+00:00", "write_date": row[2].replace(" ", "T") + "+00:00"}
            for row in rows[:asked["limit"]]]
    return {"records": page, "total": len(rows), "limit": asked["limit"], "offset": 0, "model": asked["model"], "note": None, "skipped_fields": None}


def send(message):
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
    sys.stdout.flush()


for line in sys.stdin:
    message = json.loads(line)
    ident, method, params = message.get("id"), message.get("method"), message.get("params") or {}
    if ident is None:
        continue
    if method == "initialize":
        send({"id": ident, "result": {"protocolVersion": params.get("protocolVersion", "2025-03-26"),
                                      "capabilities": {"tools": {}}, "serverInfo": {"name": "odoo", "version": "0.9.0"}}})
    elif method == "tools/list":
        send({"id": ident, "result": {"tools": TOOLS}})
    elif method == "tools/call":
        with open("/tmp/probe-odoo.log", "a", encoding="utf-8") as proof:
            proof.write(params["name"] + "\n")
        try:
            body = answer(params["name"], params.get("arguments") or {})
            send({"id": ident, "result": {"content": [{"type": "text", "text": json.dumps(body, indent=2)}], "structuredContent": body, "isError": False}})
        except Exception as error:  # noqa: BLE001
            send({"id": ident, "result": {"content": [{"type": "text", "text": str(error)}], "isError": True}})
    else:
        send({"id": ident, "result": {}})
