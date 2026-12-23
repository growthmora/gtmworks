"""The one way gtmworks's plugin calls a connected App with no model (#4198, #4204): a named read tool, whole or not at all.

The Engine's allowlist (scripts/engine-managed.yml ``mcp_allowlist``) names servers, not tools, so the tools that may be
called are READS below, checked before every call. What reads through it: the Numbers page's ad spend (ad_spend.py) and a
Routine's look for something new (odoo_records.py). An App's connection lives in the gateway's process, so both run there
(docs/engine-probes/app-read.md).
"""
from __future__ import annotations

import json
import logging

# Every tool this path may call, by app. A tool that writes or spends is never added here.
READS = {
    "meta-ads": ("ads_get_ad_accounts", "ads_get_ad_entities"),
    # mcp-server-odoo 0.9.0, each marked read-only there (docs/odoo.md).
    "odoo": ("search_records", "list_models", "get_fields"),
}

logger = logging.getLogger(__name__)


class Unread(Exception):
    """The app did not give the answer whole. ``said`` is the app's or the Engine's own words, when it gave any."""

    def __init__(self, why: str, said: str = ""):
        super().__init__(why)
        self.said = said


class Refused(Exception):
    """A tool that is not in READS."""


def read_tool(call, server: str, tool: str, arguments: dict) -> dict:
    """One allowed read tool's answer as an object. `call(server, tool, arguments)` is the Engine's ``call_mcp``."""
    if tool not in READS.get(server, ()):
        raise Refused(f"{server}/{tool}")
    try:
        said = call(server, tool, arguments)
    except Unread:
        raise
    except Exception as error:
        logger.warning("gtmworks: %s/%s could not be called: %s", server, tool, type(error).__name__)
        raise Unread("call") from error
    if isinstance(said, dict) and said.get("truncated"):
        raise Unread("cut")
    if not isinstance(said, dict) or said.get("ok") is not True:
        raise Unread("answer", str(said.get("error") or "")[:300] if isinstance(said, dict) else "")
    for body in (said.get("structuredContent"), said.get("result")):
        if isinstance(body, str):
            try:
                body = json.loads(body)
            except ValueError:
                continue
        if isinstance(body, dict):
            return body
    raise Unread("shape")
