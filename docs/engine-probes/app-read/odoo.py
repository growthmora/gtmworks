"""A stand-in of mcp-server-odoo 0.9.0 for #4199's probe, over stdio, answering in the shapes that server gave over Odoo 19
(app-read/odoo/run.sh). 250 orders in EGP and 3 in USD in any period, and 130 leads,
50 of the first and 30 of the last from one campaign (#4200); a filter on a field named `wrong` is
refused as Odoo refuses it. Every tool called is written to /tmp/probe-odoo.log in the Engine's container."""
import json
import sys
from datetime import datetime, timedelta

READ = {"readOnlyHint": True, "destructiveHint": False}
TOOLS = [{"name": name, "description": name, "inputSchema": {"type": "object", "properties": {}}, "annotations": hint}
         for name, hint in (("aggregate_records", READ), ("get_fields", READ), ("search_records", READ), ("create_record", {"readOnlyHint": False}))]


def send(message):
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
    sys.stdout.flush()


def answer(name, asked):
    if name == "get_fields":
        return {"model": asked["model"], "fields": [{"name": one, "type": "datetime", "relation": None, "searchable": True} for one in asked["field_names"]], "total": 1}
    if any(isinstance(term, list) and term[0] == "wrong" for term in asked["domain"]):
        raise ValueError(f"Error executing tool {name}: Invalid field '{asked['model']}.wrong' in request")
    winter = [1, "Winter campaign"]
    if asked["model"] == "utm.campaign":
        groups = [{"title": winter[1], "__count": 1, "__extra_domain": []}]
        return {"groups": groups, "model": asked["model"], "groupby": asked["groupby"], "aggregates": asked["aggregates"], "has_more": False, "next_hint": None}
    if "campaign_id" in (asked.get("groupby") or []):
        egp, usd = [74, "EGP"], [1, "USD"]
        groups = [{"campaign_id": winter, "__count": 30}, {"campaign_id": False, "__count": 100}] if asked["model"] == "crm.lead" else [
            {"campaign_id": winter, "currency_id": egp, "__count": 50, "amount_total:sum": 505.0}, {"campaign_id": False, "currency_id": egp, "__count": 200, "amount_total:sum": 2020.0},
            {"campaign_id": False, "currency_id": usd, "__count": 3, "amount_total:sum": 22.5}]
        return {"groups": groups, "model": asked["model"], "groupby": asked["groupby"], "aggregates": asked["aggregates"], "has_more": False, "next_hint": None}
    by = (asked.get("groupby") or [""])[0]
    if by != "currency_id" and by:
        start = datetime.fromisoformat(next(term[2] for term in asked["domain"] if term[1] == ">="))
        many = (250, 3) if asked["model"] == "sale.order" else (100, 30)
        named = [[str(start + timedelta(days=after)), "x"] for after in (2, 6)] if by.endswith(":day") else [[7, "Spring page"], False]
        return {"groups": [{by: name, "__count": count, "__extra_domain": []} for name, count in zip(named, many)], "model": asked["model"], "groupby": [by], "aggregates": asked["aggregates"], "has_more": False, "next_hint": None}
    groups = [{"__count": 130, "__extra_domain": []}] if not asked.get("groupby") else [
        {"currency_id": [74, "EGP"], "__count": 250, "amount_total:sum": 2525.0000000000005, "__extra_domain": []},
        {"currency_id": [1, "USD"], "__count": 3, "amount_total:sum": 22.5, "__extra_domain": []}]
    return {"groups": groups, "model": asked["model"], "groupby": asked.get("groupby") or [], "aggregates": asked["aggregates"], "has_more": False, "next_hint": None}


for line in sys.stdin:
    message = json.loads(line)
    ident, method, params = message.get("id"), message.get("method"), message.get("params") or {}
    if ident is None:
        continue
    if method == "initialize":
        send({"id": ident, "result": {"protocolVersion": params.get("protocolVersion", "2025-03-26"),
                                      "capabilities": {"tools": {}}, "serverInfo": {"name": "odoo", "version": "1"}}})
    elif method == "tools/list":
        send({"id": ident, "result": {"tools": TOOLS}})
    elif method == "tools/call":
        with open("/tmp/probe-odoo.log", "a", encoding="utf-8") as proof:
            proof.write(params["name"] + "\n")
        try:
            body = answer(params["name"], params.get("arguments") or {})
            send({"id": ident, "result": {"content": [{"type": "text", "text": json.dumps(body)}], "structuredContent": body, "isError": False}})
        except ValueError as error:
            send({"id": ident, "result": {"content": [{"type": "text", "text": str(error)}], "isError": True}})
    else:
        send({"id": ident, "result": {}})
