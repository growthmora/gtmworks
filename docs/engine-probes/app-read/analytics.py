"""A stand-in of analytics-mcp 1.1.0 for #5160's probe, over stdio, answering in the shapes that server's own code gives: an
answer is one text of JSON, the list of accounts a JSON list. 1101 visits of campaign 1, 16 of which began checkout, and 40 with
no campaign; two properties. Every tool called is written to /tmp/probe-analytics.log in the Engine's container."""
import json
import sys

READ = {"readOnlyHint": True, "destructiveHint": False}
TOOLS = [{"name": name, "description": name, "inputSchema": {"type": "object", "properties": {}}, "annotations": READ}
         for name in ("get_account_summaries", "run_report", "get_property_details")]


def send(message):
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
    sys.stdout.flush()


def answer(name, asked):
    if name == "get_account_summaries":
        return [{"name": "accountSummaries/1", "account": "accounts/1", "display_name": "Shop", "property_summaries": [
            {"property": f"properties/{ident}", "display_name": title, "property_type": "PROPERTY_TYPE_ORDINARY", "parent": "accounts/1", "can_edit": False}
            for ident, title in (("12", "Website"), ("34", "Other"))]}]
    counts = [("(not set)", 7), ("1", 16)] if asked.get("dimension_filter") else [("(not set)", 40), ("1", 1101)]
    return {"dimension_headers": [{"name": "sessionCampaignId"}], "metric_headers": [{"name": "sessions", "type_": "TYPE_INTEGER"}],
            "rows": [{"dimension_values": [{"value": ident}], "metric_values": [{"value": str(count)}]} for ident, count in counts], "row_count": 2,
            "metadata": {"currency_code": "EGP", "time_zone": "America/Los_Angeles", "data_loss_from_other_row": False, "sampling_metadatas": [], "data_truncation_reasons": []},
            "kind": "analyticsData#runReport", "totals": [], "maximums": [], "minimums": []}


for line in sys.stdin:
    message = json.loads(line)
    ident, method, params = message.get("id"), message.get("method"), message.get("params") or {}
    if ident is None:
        continue
    if method == "initialize":
        send({"id": ident, "result": {"protocolVersion": params.get("protocolVersion", "2025-03-26"),
                                      "capabilities": {"tools": {}}, "serverInfo": {"name": "analytics", "version": "1"}}})
    elif method == "tools/list":
        send({"id": ident, "result": {"tools": TOOLS}})
    elif method == "tools/call":
        with open("/tmp/probe-analytics.log", "a", encoding="utf-8") as proof:
            proof.write(params["name"] + "\n")
        body = answer(params["name"], params.get("arguments") or {})
        send({"id": ident, "result": {"content": [{"type": "text", "text": json.dumps(body, indent=2)}], "isError": False}})
    else:
        send({"id": ident, "result": {}})
