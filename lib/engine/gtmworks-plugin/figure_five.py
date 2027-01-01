"""The figures of the Numbers page as the Agents' tool and a Target read them (#5940, ADR 0102 item 1): spend, visits, leads, sales and
revenue, and what a lead and a sale cost. Each is the very read the page makes (ad_spend.py, visits.py, sales.py), over the page's
days or over a Target's window, and is given from the same kept reading, so the two never say two values.

What a lead or a sale costs is worked out as the page does (lib/numbers.mjs ``costEach``): the same days, both readings whole, one
currency; with no lead or no sale there is no cost, and why is said.
"""
from __future__ import annotations

import threading
from collections import defaultdict
from decimal import Decimal

from . import ad_spend, app_read, sales, visits
from .figure_ask import decimal_of, written

FIVE = ("spend", "visits", "leads", "sales", "revenue", "costPerLead", "costPerSale")
# Those a Target may stand on, each a tile of the page. What may be spent is a limit and no Target (ADR 0112), and visits have no tile.
TARGETED = ("leads", "sales", "revenue", "costPerLead", "costPerSale")
# Those a smaller value of which is better: a Target on one says at most.
LESS = ("spend", "costPerLead", "costPerSale")
MONEY = ("spend", "revenue", "costPerLead", "costPerSale")
APPS = {"spend": "Meta Ads", "visits": "Google Analytics", "leads": "Odoo", "sales": "Odoo", "revenue": "Odoo",
        "costPerLead": "Meta Ads, Odoo", "costPerSale": "Meta Ads, Odoo"}


def _sentence(key: str, rule: dict | None) -> str:
    sold = (rule or {}).get("sales")
    came = (rule or {}).get("leads")
    orders = f"orders in Odoo that match {sold['filter']}, each on its {sold['date']}" if sold else "confirmed orders in Odoo, each on its order date"
    return {
        "spend": "What the Company's picked ad accounts spent in Meta Ads.",
        "visits": "Visits to the website, each one session in Google Analytics.",
        "leads": f"Leads in Odoo that match {came['filter']}, each on the day it was made." if came else "Every lead in Odoo, a lost one included, on the day it was made.",
        "sales": f"The {orders}.",
        "revenue": f"The total, tax included and in each order's own currency, of the {orders}.",
        "costPerLead": "The ad spend divided by the leads of the same days.",
        "costPerSale": "The ad spend divided by the sales of the same days.",
    }[key]


def cost(spent: dict, counted: dict) -> dict:
    if spent.get("state") != "read" or counted.get("state") != "read":
        return {"state": "unread", "why": "unread"}
    if not counted["count"]:
        return {"state": "unread", "why": "no_count"}
    amounts, revenue = spent["spend"], counted.get("revenue")
    if len(amounts) != 1 or revenue is not None and [one["currency"] for one in revenue] != [amounts[0]["currency"]]:
        return {"state": "unread", "why": "currencies"}
    each = decimal_of(Decimal(amounts[0]["value"]) / counted["count"])
    return {"state": "read", "at": min(spent["at"], counted["at"]), "values": [{"value": written(each), "unit": amounts[0]["currency"]}]}


class Five:
    """One Company's own figures of the page. `open_one(kind)` gives its Company class for one App."""

    def __init__(self, open_one):
        self.open_one, self.kept, self.asking = open_one, {}, defaultdict(threading.Lock)

    def _over(self, kind, span: dict) -> dict:
        """One App's reading of these days, asked once for all the figures made of it."""
        key = (kind.APP, span["since"], span["until"])
        # Several are read side by side: the first to need an App's reading asks it, and the others wait for that one.
        with self.asking[key]:
            if key not in self.kept:
                self.kept[key] = self.open_one(kind).over(span)
            return self.kept[key]

    def read(self, key: str, span: dict) -> dict:
        """A figure over these days: ``{state, why}``, or its values, one a currency, with when it was read and what it counts."""
        odoo = self._over(sales.Company, span) if key not in ("spend", "visits") else None
        part = lambda name: odoo[name] if odoo["state"] == "read" else odoo  # noqa: E731
        if key in ("costPerLead", "costPerSale"):
            said = cost(self._over(ad_spend.Company, span), part("leads" if key == "costPerLead" else "sales"))
        elif key == "spend":
            said = self._over(ad_spend.Company, span)
            said = said if said["state"] != "read" else {"state": "read", "at": said["at"], "values": [{"value": one["value"], "unit": one["currency"]} for one in said["spend"]]}
        elif key == "visits":
            said = self._over(visits.Company, span)
            said = said if said["state"] != "read" else {"state": "read", "at": said["at"], "values": [{"value": str(said["count"]), "unit": "visits"}]}
        else:
            said = part("leads" if key == "leads" else "sales")
            if said["state"] == "read":
                values = [{"value": one["value"], "unit": one["currency"]} for one in said["revenue"]] or [{"value": "0", "unit": None}] if key == "revenue" else [{"value": str(said["count"]), "unit": key}]
                said = {"state": "read", "at": said["at"], "values": values}
        if said["state"] != "read":
            said = {"state": "unread", "why": said.get("why") or said["state"]}
        return {**said, "sentence": _sentence(key, odoo and odoo.get("rule")), "source": APPS[key]}


def engine(ctx, main: str, profiles: list[str], until: float, zone) -> Five:
    """The figures of a Company in the gateway, each App through the profiles that hold it."""
    return Five(lambda kind: app_read.company(ctx, kind, main, profiles, until, zone))
