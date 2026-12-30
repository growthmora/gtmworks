"""Whether an App whose server runs and lists its tools can also reach the service it is for (#5145).

A server started as a command answers the Engine's own test from inside the Work sandbox, whether or not it can reach
anything outside it: an Odoo server with no way out lists every tool and fails every read. So the test of a server known
here ends with one read through it, of a tool that changes nothing and needs no right of its own in the service.

The Engine's test (hermes_cli/mcp_config.py ``_probe_single_server``) closes its connection before it answers and has no
place for a call, and the gateway's ``ctx.call_mcp`` knows only the Apps its last pass connected, never one being tested.
This opens a connection as that test does, by the same functions, and closes it. gtmworks asks for it in the test's own
turn (lib/engine/apps.mjs), as the Engine's probes share one loop.
"""
from __future__ import annotations

import asyncio
import itertools
import logging
import re
import shlex

logger = logging.getLogger(__name__)

# The read of each server known here, by the package its command names. Never a tool that writes.
# - mcp-server-odoo signs in to Odoo before any call and answers with why it could not; this one reads the user it is.
READS = {"mcp-server-odoo": "get_current_context"}
# One start of the server and its read, which take about a second: the server started a moment ago for the test, so its package
# is there, and its service answered it or refused it then. Short, as every other App's test waits behind this one.
SECONDS = 8.0
CLOSE_SECONDS = 12.0


def _package(line: str) -> str:
    """The package a command server's line runs, as gtmworks wrote the line (lib/sandbox-command.mjs sandboxServer): after its
    ``exec``, and after the ``--`` that ends the key helper's own words when it has keys. Only the place the package is run from
    counts, by its own name or by ``uvx``: the same word in another server's arguments is that server's business."""
    try:
        words = shlex.split(line)
        words = words[words.index("exec") + 1:]
        if words[:2] == ["python3", "-c"] and any(word.startswith("GTMW_KEY_") for word in words[3:]):
            words = words[words.index("--") + 1:]
    except ValueError:
        return ""
    if words[:1] == ["env"]:
        words = list(itertools.dropwhile(lambda word: "=" in word, words[1:]))
    if words and words[0].rpartition("/")[2] == "uvx":
        words = words[2:] if words[1:2] == ["--from"] else words[1:]
    return re.split("[=@]", words[0])[0] if words else ""


def read_of(entry) -> str | None:
    """The tool a server's one read is made with, None for a server not known here. A command server's own command is the last
    argument of its ``ssh``."""
    args = entry.get("args") if isinstance(entry, dict) and entry.get("command") == "ssh" else None
    return READS.get(_package(args[-1])) if isinstance(args, list) and args and isinstance(args[-1], str) else None


async def _read(name: str, entry: dict, tool: str) -> str | None:
    """The server's own words of why its read failed, None when it did not fail."""
    from tools.mcp.handlers import _error_result_text
    from tools.mcp.manager import _connect_server
    from tools.mcp.models import mcp_field
    from tools.mcp.runtime import capture_connected_servers

    opened: list = []

    async def asked():
        with capture_connected_servers(opened):
            server = await _connect_server(name, entry)
        if tool not in {one.name for one in server._tools}:
            return None
        result = await server.session.call_tool(tool, arguments={})
        return (_error_result_text(result) or "The read failed.") if mcp_field(result, "is_error", "isError", False) else None

    try:
        return await asyncio.wait_for(asked(), timeout=SECONDS)
    finally:
        for server in opened:
            await server.shutdown()


def reaches(name: str, entry) -> dict:
    """``{"reaches": False, "error": why}`` when the server's own answer says that its read failed; ``{"reaches": True}`` for
    any other, one not known here or that gave no answer in time included: only what the server says is held against it."""
    tool = read_of(entry)
    if tool is None:
        return {"reaches": True}
    from hermes_cli.mcp_config import _resolve_mcp_server_config, redact_mcp_probe_text
    from tools.mcp.runtime import _ensure_mcp_loop, _run_on_mcp_loop, _stop_mcp_loop_if_idle

    given = _resolve_mcp_server_config({**entry, "connect_timeout": SECONDS})
    _ensure_mcp_loop()
    try:
        error = _run_on_mcp_loop(lambda: _read(name, given, tool), timeout=SECONDS + CLOSE_SECONDS)
    except Exception as failed:  # noqa: BLE001 - the Engine's own test just answered for this server; this one says no more
        logger.warning("gtmworks: %s listed its tools and its read gave no answer (%s)", name, type(failed).__name__)
        return {"reaches": True}
    finally:
        _stop_mcp_loop_if_idle()
    return {"reaches": True} if error is None else {"reaches": False, "error": redact_mcp_probe_text(error)}
