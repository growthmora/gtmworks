"""gtmworks's own sales.py over the real mcp-server-odoo and the Odoo run.sh stands up (#4199): ``probe.py <server> <plugin>``.
The Engine's part of the call (its envelope, its profiles) is ../probe.mjs's; here the server's answers are the real ones."""
import contextlib
import datetime
import importlib
import json
import pathlib
import sqlite3
import subprocess
import sys
import tempfile
import types
from zoneinfo import ZoneInfo

server = subprocess.Popen([sys.argv[1]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
asked = 0


def rpc(method, params, answered=True):
    global asked
    asked += answered
    server.stdin.write(json.dumps({"jsonrpc": "2.0", "method": method, "params": params, **({"id": asked} if answered else {})}) + "\n")
    server.stdin.flush()
    while answered:
        said = json.loads(server.stdout.readline())
        if said.get("id") == asked:
            return said["result"]


tools = set()


def call(_server, tool, arguments, _timeout):
    tools.add(tool)
    said = rpc("tools/call", {"name": tool, "arguments": arguments})
    text = "".join(part.get("text", "") for part in said["content"])
    return {"ok": False, "error": text} if said.get("isError") else {"ok": True, "result": text, "structuredContent": said["structuredContent"]}


folder = pathlib.Path(tempfile.mkdtemp())
storage = types.ModuleType("plugins.plugin_storage")
storage.plugin_db = lambda name: sqlite3.connect(folder / "data.db")
sys.modules["plugins"], sys.modules["plugins.plugin_storage"] = types.ModuleType("plugins"), storage
package = types.ModuleType("gtmworks_plugin")
package.__path__ = [sys.argv[2]]
sys.modules["gtmworks_plugin"] = package
sales = importlib.import_module("gtmworks_plugin.sales")
company = lambda zone=datetime.timezone.utc: sales.Company("co-a", ["co-a"], lambda profile: contextlib.nullcontext(), call, now=lambda: datetime.datetime.now(zone))  # noqa: E731


def expect(what, got, want):
    print(f"{'ok ' if got == want else 'NOT'} {what}: {json.dumps(got)}")
    if got != want:
        sys.exit(f"{what}: expected {json.dumps(want)}")


def figures():
    read = company().sales(7, True)
    return [[read[name]["sales"].get("count"), read[name]["sales"].get("revenue"), read[name]["leads"].get("count")] for name in ("current", "previous")]


def charts(zone):
    """The sales and leads by day, oldest first, and by channel (#4201)."""
    read = company(zone).charts(7)
    return [[read[part]["series"][0]["days"], [[one["name"], one["value"]] for one in read[part]["series"][0]["channels"]]] for part in ("sales", "leads")]


def sums(**all):
    return [{"currency": currency, "value": value} for currency, value in all.items()]


rpc("initialize", {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "probe", "version": "1"}})
rpc("notifications/initialized", {}, answered=False)
expect("confirmed orders and every lead, both periods", figures(), [[253, sorted(sums(EGP="2525.0", USD="22.5"), key=lambda one: one["currency"]), 130], [40, sums(EGP="200.0"), 0]])
came = [["Spring page", 250], [None, 3]], [[None, 80], ["Spring page", 50]]
expect("by day and by channel, days cut in Cairo: a second before midnight is the day before", charts(ZoneInfo("Africa/Cairo")),
       [[[0, 0, 0, 1, 252, 0, 0], came[0]], [[0, 0, 0, 0, 130, 0, 0], came[1]]])
expect("the same with each day asked by itself, for a clock that names no zone", charts(datetime.timezone(ZoneInfo("Africa/Cairo").utcoffset(datetime.datetime.now()))),
       [[[0, 0, 0, 1, 252, 0, 0], came[0]], [[0, 0, 0, 0, 130, 0, 0], came[1]]])
by_campaign = company().campaigns(7)
amounts = lambda rows: {row["campaign"]: [row["count"], *sorted(f"{one['value']} {one['currency']}" for one in row.get("revenue", []))] for row in rows}  # noqa: E731
expect("the orders by campaign, two of one name together", amounts(by_campaign["sales"]["rows"]), {"Winter campaign – 20% off": [23, "202.0 EGP", "22.5 USD"], "Summer": [15, "151.5 EGP"], None: [215, "2171.5 EGP"]})
expect("the leads by campaign, one archived since included", amounts(by_campaign["leads"]["rows"]), {"Winter campaign – 20% off": [30], "Gone": [5], None: [95]})
expect("every campaign Odoo knows, by the name it shows", sorted(by_campaign["known"]["names"]), ["Gone", "Quiet", "Summer", "Winter campaign – 20% off"])
wholly = {"filter": '[["invoice_status", "=", "invoiced"], ["invoice_ids.move_type", "=", "out_invoice"], ["invoice_ids.payment_state", "in", ["paid", "in_payment"]], ["invoice_ids", "not any", [["state", "=", "posted"], ["payment_state", "not in", ["paid", "in_payment"]]]]]', "date": "invoice_ids.matched_payment_ids.date"}
expect("orders invoiced and paid in full, on their first payment's day, none half paid", company().save(wholly, {"filter": '[["type", "=", "opportunity"]]'}), {"state": "saved", "days": 30, "sales": 2, "leads": 65})
expect("one paid in two parts is one sale, in the first part's period", figures(), [[1, sums(EGP="1000.0"), 65], [1, sums(EGP="500.0"), 0]])
expect("by the day of the first payment", charts(ZoneInfo("Africa/Cairo"))[0], [[0, 0, 0, 1, 0, 0, 0], [[None, 1]]])
order = '[["state", "=", "sale"]]'
one = '[["state", "=", "sale"], ["company_id.name", "=", "My Company"]]'
expect("one legal company's", company().save({"filter": one, "date": "date_order"}, {"filter": '[["company_id.name", "=", "Another"]]'}), {"state": "saved", "days": 30, "sales": 293, "leads": 0})
expect("no lost lead", company().save(None, {"filter": '[["active", "=", true]]'})["leads"], 110)
refused = {"state": "refused", "part": "sales"}
expect("a field Odoo does not have", company().save({"filter": '[["wrong", "=", 1]]', "date": "date_order"}, None), {**refused, "why": "odoo", "said": "Invalid field 'sale.order.wrong' in request"})
expect("an operator Odoo does not have", company().save({"filter": '[["state", "is", "sale"]]', "date": "date_order"}, None), {**refused, "why": "odoo", "said": "Invalid operator in condition ('state', 'is', 'sale')"})
expect("a date that is none", company().save({"filter": order, "date": "invoice_ids.name"}, None), {**refused, "why": "not_date", "field": "invoice_ids.name"})
expect("a date field Odoo does not have", company().save({"filter": order, "date": "invoice_ids.wrong"}, None), {**refused, "why": "no_field", "field": "invoice_ids.wrong"})
expect("the tools that were called", sorted(tools), ["aggregate_records", "get_fields"])
server.kill()
print("PROBE PASSED")
