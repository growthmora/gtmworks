"""A stand-in of Meta's Ads MCP server for #4198's probe, over stdio, answering in the shapes read live on 2026-12-23 (the
issue holds them). It sees 30 ad accounts on two pages; account 1 spent 1234.56 EGP in any period, account 2 nothing
(#4201: on its first and fourth days, the channels a hair short of it). Account 1 has 30 campaigns on two pages, one of which
spent 1000 on two ads, and an archived one that spent 200 on one (#4200).
Every tool called is written to /tmp/probe-meta.log in the Engine's container, `ads_update_entity` included."""
import json
import sys
from datetime import date, timedelta

READ = {"readOnlyHint": True, "destructiveHint": False}
TOOLS = [{"name": name, "description": name, "inputSchema": {"type": "object", "properties": {}}, "annotations": hint}
         for name, hint in (("ads_get_ad_accounts", READ), ("ads_get_ad_entities", READ), ("ads_update_entity", {"readOnlyHint": False}))]
ACCOUNTS = [{"ad_account_id": str(n), "ad_account_name": f"Account {n}", "business_id": "9", "business_name": "Example",
             "is_ads_mcp_enabled": True, "is_ads_mcp_disabled_reason": None, "account_status": "ACTIVE", "is_queryable": True,
             "not_queryable_reason": None, "has_payment_method": True, "currency": "EGP", "currency_offset": 100, "min_daily_budget": 5000}
            for n in range(1, 31)]


def send(message):
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
    sys.stdout.flush()


def answer(name, asked):
    if name == "ads_get_ad_accounts":
        at = int(asked.get("cursor") or 0)
        body = {"ad_accounts": ACCOUNTS[at:at + asked["limit"]]}
        if at + asked["limit"] < len(ACCOUNTS):
            body["next_cursor"] = str(at + asked["limit"])
        return body
    if asked["level"] != "ad_account":
        filters = {one["field"]: one["value"] for one in asked.get("filtering", [])}
        gone, ads = "effective_status" in filters, asked["level"] == "ad"
        rows = [] if asked["ad_account_id"] != "1" else [("a9", "Old ad", 200)] if gone and ads else [("c99", "Archived", 200)] if gone else (
            [("a1", "Video 1", 900), ("a2", "Static", 100)] if ads else [("c1", "Winter campaign", 1000)] + [(f"c{n}", f"Campaign {n}", 0) for n in range(2, 31)])
        if ads and filters["campaign.id"] != (["c99"] if gone else ["c1"]):
            rows = []
        at = int(asked.get("cursor") or 0)
        page = [{"id": ident, "name": name, **({"amount_spent": {"value": str(spent), "unit": "EGP", "formatted": "x"}} if spent else {})} for ident, name, spent in rows[at:at + asked["limit"]]]
        return {"ad_entities": json.dumps(page), **({"pagination": {"next_cursor": str(at + asked["limit"])}} if at + asked["limit"] < len(rows) else {})}
    row = {"id": asked["ad_account_id"], "name": "x"}
    spent = lambda value: {"amount_spent": {"value": value, "unit": "EGP", "formatted": "x"}} if row["id"] == "1" else {}  # noqa: E731
    since = date.fromisoformat(json.loads(asked["time_range"])["since"])
    if "timezone_name" in asked["fields"]:
        return {"ad_entities": json.dumps([{**row, "timezone_name": "America/Los_Angeles"}])}
    if asked.get("time_increment") or asked.get("breakdowns"):
        days = [{"date_start": day, "date_stop": day, **spent(value)} for day, value in ((str(since), "1000"), (str(since + timedelta(days=3)), "234.56"))]
        rows = days if asked.get("time_increment") else [{"publisher_platform": "facebook", **spent("1234.5")}, {"publisher_platform": "unknown", **spent("0.05")}]
        return {"ad_entities": json.dumps([{**row, **one} for one in rows] if row["id"] == "1" else [])}
    if row["id"] == "1":
        row["amount_spent"] = {"value": "1234.56", "unit": "EGP", "formatted": "EGP1,234.56"}
    return {"ad_entities": json.dumps([row]), "next_actions": {"execution_guidance": "x", "actions": [{"tool": "ads_update_entity"}]}}


for line in sys.stdin:
    message = json.loads(line)
    ident, method, params = message.get("id"), message.get("method"), message.get("params") or {}
    if ident is None:
        continue
    if method == "initialize":
        send({"id": ident, "result": {"protocolVersion": params.get("protocolVersion", "2025-03-26"),
                                      "capabilities": {"tools": {}}, "serverInfo": {"name": "meta", "version": "1"}}})
    elif method == "tools/list":
        send({"id": ident, "result": {"tools": TOOLS}})
    elif method == "tools/call":
        with open("/tmp/probe-meta.log", "a", encoding="utf-8") as proof:
            proof.write(params["name"] + "\n")
        body = answer(params["name"], {"client_conversation_id": "", **(params.get("arguments") or {})})
        send({"id": ident, "result": {"content": [{"type": "text", "text": json.dumps(body)}], "structuredContent": body, "isError": False}})
    else:
        send({"id": ident, "result": {}})
