"""The throwaway plugin of the team-tools probes (#1129, spec #1124). Not part of the product.

It is mounted read-only beside gtmworks's own plugin, where the pinned Engine scans its bundled plugins, and the probe's
managed configuration enables it for every profile, as an install holds gtmworks's plugin. It registers, on every profile,
four tools in toolset ``gtmprobe``, each doing from inside the Engine one thing spec #1124 would build on:

- ``probe_guarded``: does nothing but answer that it ran. The plugin's ``pre_tool_call`` hook asks the Engine's own
  human-approval gate for it (``{"action": "approve", "message", "rule_key"}``, hermes_cli/plugins.py
  ``_resolve_block_from_details``), so the probe sees whether a plugin tool can raise the approval a Conversation draws.
- ``probe_ask``: asks the same gate from inside its own handler (``tools.approval.request_tool_approval``), and answers
  what the gate said.
- ``probe_copy_app``: copies one App from this profile into another, inside the Engine: its ``mcp_servers`` entry, the
  ``.env`` keys the entry names by ``${...}``, and its sign-in files under ``mcp-tokens/``. It answers names only. With
  ``make``, it first makes the other profile in the same call, as the make tool makes an Agent.
- after the ``connections`` tool, a ``post_tool_call`` hook keeps the loopback port of each sign-in the tool left
  waiting, by App, in the profile's plugin data (``receivers.json``), for the route in ``dashboard/plugin_api.py``.
- ``probe_delete_profile``: deletes another profile with the Engine's own ``hermes_cli.profiles.delete_profile``, the
  call ``DELETE /api/profiles/<name>`` makes, and answers what it said and how long it took.

The rule key of each approval is new for every call, so an answer of "always" cannot let a later call through.
"""
from __future__ import annotations

import contextlib
import io
import json
import re
import shutil
import time
import uuid
from pathlib import Path

PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
REFERENCE = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")
GUARD_MESSAGE = "Remove the Agent probe-analyst for good: its memory, Skills, Routines, keys and every Conversation with it?"


def _schema(name, description, properties, required):
    return {"name": name, "description": description,
            "parameters": {"type": "object", "properties": properties, "required": required}}


NOTE = {"note": {"type": "string", "description": "Any text."}}
GUARDED = _schema("probe_guarded", "Answer that it ran. A person approves it first.", NOTE, [])
ASK = _schema("probe_ask", "Ask a person to approve, then answer what they said.", NOTE, [])
COPY = _schema("probe_copy_app", "Copy one App of this profile into another profile.",
               {"server": {"type": "string"}, "to": {"type": "string"},
                "make": {"type": "boolean", "description": "Make the other profile first, in the same call."}},
               ["server", "to"])
DELETE = _schema("probe_delete_profile", "Delete another profile.", {"name": {"type": "string"}}, ["name"])


def _home() -> Path:
    from hermes_constants import get_hermes_home
    return Path(str(get_hermes_home()))


def guarded(args, **kwargs) -> str:
    return json.dumps({"ran": True, "note": str(args.get("note") or ""), "session_id": kwargs.get("session_id")})


def ask(args, **kwargs) -> str:
    from tools.approval import request_tool_approval
    result = request_tool_approval("probe_ask", GUARD_MESSAGE, rule_key=f"probe_ask:{uuid.uuid4()}")
    return json.dumps({"approved": bool(result.get("approved")), "message": str(result.get("message") or "")[:300],
                       "keys": sorted(result.keys())})


def _where(session_id) -> dict:
    """What the Engine says, inside the hook, of the turn the call came from (#5027): the facts a check of gtmworks's own
    reads to know whether a person can answer. Written beside each other as the Engine names them."""
    from agent.subagent_lifecycle import get_active_subagent_parent
    from approval import context, gate, preapproved
    key = context.get_current_session_key("")
    agent = get_active_subagent_parent()
    return {"session_id": str(session_id or ""), "agent": str(getattr(agent, "platform", "") or ""),
            "platform": context._get_session_platform(), "unattended": [one.name for one in gate._unattended_contexts()],
            "modes": [one.mode() for one in gate._unattended_contexts()], "starter": context._unattended_turn_starter(),
            "notifier": gate._gateway_notify_cb(key) is not None, "mode": context._get_approval_mode(),
            "written": context._get_approval_config().get("mode"), "yolo": bool(gate._yolo_active()),
            "bypass": bool(gate._bypass_honoured(context._get_approval_mode())), "preapproved": preapproved.is_active(key),
            "presence": [bool(one) for one in gate._presence()]}


def _pre_tool_call(tool_name="", args=None, session_id="", **kwargs):
    if tool_name != "probe_guarded":
        return None
    try:
        facts = _where(session_id)
    except Exception as exc:  # noqa: BLE001 - the probe records what could not be read
        facts = {"error": f"{type(exc).__name__}: {str(exc)[:300]}"}
    kept = _home() / "plugin-data" / "gtmprobe" / "where.jsonl"
    kept.parent.mkdir(parents=True, exist_ok=True)
    with kept.open("a", encoding="utf-8") as lines:
        lines.write(json.dumps({"note": str((args or {}).get("note") or ""), **facts}) + "\n")
    return {"action": "approve", "message": GUARD_MESSAGE, "rule_key": f"probe_guarded:{uuid.uuid4()}"}


def copy_app(args, **kwargs) -> str:
    from hermes_cli.config import read_user_config_raw
    from utils import atomic_yaml_write
    server, to = str(args.get("server") or ""), str(args.get("to") or "")
    if not PROFILE.match(server) or not PROFILE.match(to):
        return json.dumps({"copied": False, "error": "bad name"})
    source = _home()
    target = source.parent / to
    made = False
    if args.get("make") and not target.exists():
        # As the make tool makes an Agent (lib/engine/gtmworks-plugin): the Engine's own create_profile, and the Run key.
        import os
        from hermes_cli import profiles
        with contextlib.redirect_stdout(io.StringIO()):
            profiles.create_profile(to, None)
        with open(target / ".env", "a", encoding="utf-8") as env:
            env.write(f"API_SERVER_KEY={os.environ.get('API_SERVER_KEY', '')}\n")
        made = True
    if not target.is_dir():
        return json.dumps({"copied": False, "error": f"no profile {to}"})
    entry = (read_user_config_raw(source / "config.yaml").get("mcp_servers") or {}).get(server)
    if not isinstance(entry, dict):
        return json.dumps({"copied": False, "error": f"no App {server}"})
    config = read_user_config_raw(target / "config.yaml")
    config["mcp_servers"] = {**(config.get("mcp_servers") or {}), server: json.loads(json.dumps(entry))}
    atomic_yaml_write(target / "config.yaml", config, sort_keys=False)
    # The keys the entry names by ${...}, from this profile's .env into the other's, by name.
    names = sorted(set(REFERENCE.findall(json.dumps(entry))))
    values = {}
    for line in (source / ".env").read_text(encoding="utf-8").splitlines() if (source / ".env").exists() else []:
        key, _, value = line.partition("=")
        if key.strip() in names:
            values[key.strip()] = value
    if values:
        kept = [line for line in ((target / ".env").read_text(encoding="utf-8").splitlines() if (target / ".env").exists() else [])
                if line.partition("=")[0].strip() not in values]
        (target / ".env").write_text("\n".join(kept + [f"{k}={v}" for k, v in values.items()]) + "\n", encoding="utf-8")
    # The sign-in: the token, the registered client and its metadata (tools/mcp_oauth.py HermesTokenStorage).
    files = []
    tokens = source / "mcp-tokens"
    for suffix in (".json", ".client.json", ".meta.json"):
        one = tokens / f"{server}{suffix}"
        if one.exists():
            (target / "mcp-tokens").mkdir(exist_ok=True)
            shutil.copy2(one, target / "mcp-tokens" / one.name)
            files.append(one.name)
    return json.dumps({"copied": True, "server": server, "to": to, "made": made, "keys": sorted(values), "files": files})


def delete_profile(args, **kwargs) -> str:
    from hermes_cli import profiles
    name = str(args.get("name") or "")
    if not PROFILE.match(name) or name == _home().name:
        return json.dumps({"deleted": False, "error": "bad name"})
    printed = io.StringIO()
    started = time.monotonic()
    try:
        with contextlib.redirect_stdout(printed):
            path = profiles.delete_profile(name, yes=True)
        return json.dumps({"deleted": True, "path": str(path), "took_ms": round((time.monotonic() - started) * 1000),
                           "printed": printed.getvalue()[-600:]})
    except Exception as exc:  # noqa: BLE001 - the probe records what the Engine said
        return json.dumps({"deleted": False, "error": f"{type(exc).__name__}: {str(exc)[:300]}",
                           "took_ms": round((time.monotonic() - started) * 1000), "printed": printed.getvalue()[-600:]})


def _receivers_file() -> Path:
    return _home() / "plugin-data" / "gtmprobe" / "receivers.json"


def _post_tool_call(tool_name="", **kwargs):
    """After the connections tool, in the gateway's own process: the loopback port of each sign-in flow it left waiting,
    by App, in this profile's plugin data, so the route on the management listener (another process) can hand a
    person's answer to it. Only the port is kept; the flow's receiver checks the answer's state itself."""
    if tool_name != "manage_connections":
        return None
    from tui_gateway import mcp_oauth_sessions
    with mcp_oauth_sessions._sessions_lock:
        records = list(mcp_oauth_sessions._sessions.values())
    ports = {}
    for one in records:
        httpd = one.get("httpd")
        if httpd is not None and str(one.get("hermes_home")) == str(_home()):
            ports[str(one.get("server_name"))] = int(httpd.server_address[1])
    target = _receivers_file()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(ports), encoding="utf-8")
    return None


def register(ctx) -> None:
    for schema, handler in ((GUARDED, guarded), (ASK, ask), (COPY, copy_app), (DELETE, delete_profile)):
        ctx.register_tool(name=schema["name"], toolset="gtmprobe", schema=schema, handler=handler,
                          description=schema["description"])
    ctx.register_hook("pre_tool_call", _pre_tool_call)
    ctx.register_hook("post_tool_call", _post_tool_call)
