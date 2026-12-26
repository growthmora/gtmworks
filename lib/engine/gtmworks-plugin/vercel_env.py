"""A webhook's secret, and its address, put into a Vercel project as environment variables (#5331, ADR 0078), when an
Administrator asks the main Agent for it in a chat. Who may ask is decided before this module, as for every act on a webhook.

The secret is read here, inside the Engine, and goes to Vercel through the App the main Agent has connected (secret_call.py keeps
it out of the Engine's log). The Agent is told the project, the variable, the environment and how it ended, in this module's own
words: Vercel's may repeat the value, so none of them is passed on, raised or logged.

What is there is read first, by name, environments and id alone. Vercel lists each variable with its value, which is dropped as it
is read, and the list is asked for behind the same guard, as one may be this very secret. Production, and a variable that is there already, are written only in a later turn, after the same Administrator's yes to
exactly that (removals.py). A new variable is made with no leave to replace, so one Vercel did not list is not overwritten.
"""
from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import urlsplit

from . import app_read, apps, removals, routines, secret_call

APP = "vercel"
# Vercel's own server. An App somebody named vercel at another address gets no secret.
SERVER = ("https", "mcp.vercel.com")
# Every tool of the App this may call. One that answers a variable's value on purpose is never added.
LIST, CREATE, EDIT = "filter_project_envs", "create_project_env", "edit_project_env"
TOOLS = (LIST, CREATE, EDIT)
ENVIRONMENTS = ("production", "preview", "development")
PROJECT = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
VARIABLE = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,99}$")
SECONDS = 30.0

COPY = (" The control that copies the secret stays the way to do it: it is under the reply that made the webhook, for an hour after "
        "that. Later, the webhook is deleted and made again to get a new one.")
MISSING = "Ask the Administrator for {what}, then call again. Nothing is sent yet."
NOT_CONNECTED = "Vercel is not connected for you, or waits for its sign-in, so nothing was sent."
NOT_VERCEL = "Your App named vercel is not Vercel's own server, so nothing was sent."
ASKS = ("Your Vercel App is set to show each call to a person before it runs, which would show the secret, so nothing was sent.")
NO_PROJECT = ("Vercel has no project named {project} that your sign-in can see, so nothing was written. Check the name with the "
              "Administrator, and the team when the project is in one.")
REFUSED = "Vercel refused it, so {variable} was not written. Its sign-in may not have the right to change this project's variables."
NOT_SENSITIVE = ("Vercel would not keep {variable} as a sensitive variable, which shows its value to nobody, so it was not written. When an "
                 "older variable has that name, the Administrator deletes it in Vercel and asks again, or chooses another name.")
UNREAD = "Vercel did not give an answer that could be read, so nothing was sent."
UNSURE = ("Vercel gave no answer that could be read after {variable} was sent, so it may or may not be written. Say so, and ask the "
          "Administrator to look for it in the project's settings.")
THERE = ("Vercel has a variable named {variable} there that it did not list for your sign-in, and it was not replaced. The "
         "Administrator changes it in Vercel, or chooses another name.")
UNSAFE = ("This secret could not be kept out of the Engine's log, so it was not sent. One that somebody chose, in place of one Hermes "
          "made, never can be.")
DEPLOY = ("The project reads the variable only after a new deployment. None was started: tell the Administrator that they need one. "
          "The secret is not in this answer and you never have it.")

_call = None


class Refused(Exception):
    """Why it ended with nothing written, in words the Agent can say."""


class _Failed(Exception):
    """A call of the App that did not do it: which of the words above says so."""


class _Unsure(_Failed):
    """It was sent, and may be written or not."""


def register(ctx) -> None:
    global _call
    _call = app_read.app_call(ctx)


def _ask_app(tool: str, arguments: dict, shape, secret: str):
    """One tool's answer. ``secret`` is what must stay out of the log, whether it is in what is sent or in what is answered."""
    if tool not in TOOLS:
        raise app_read.Refused(f"{APP}/{tool}")
    try:
        said = secret_call.call(_call, APP, tool, arguments, secret, SECONDS)
    except secret_call.Unsafe:
        raise _Failed(UNSAFE) from None
    except Exception:  # noqa: BLE001 - its text may hold what was sent
        raise _Failed(UNREAD) from None
    try:
        return app_read.body_of(said, shape)
    except app_read.Unread as unread:
        raise _Failed(_why(unread.said or "MCP")) from None


def _why(said: str) -> str:
    if re.search(r"requires re-authentication|is not connected", said):
        return NOT_CONNECTED
    if re.search(r"already exists|env_conflict|env_already_exists", said, re.IGNORECASE):
        return THERE
    # Its own words about the type, not what it was sent, which it may repeat.
    if re.search(r"\bsensitive\b", re.sub(r"type[\\\"'\s:=]+sensitive", "", said), re.IGNORECASE):
        return NOT_SENSITIVE
    if re.search(r"not_found|project[^.]{0,120}not found|\b404\b", said, re.IGNORECASE):
        return NO_PROJECT
    # The Engine's own words for a call that broke, or the App's for a fault of its own: whether it was done is not known.
    fault = re.search(r"time[d ]*out|internal[ _]server|unavailable|bad gateway|\b50[0234]\b", said, re.IGNORECASE)
    return UNREAD if fault or said.startswith("MCP") and not re.search(r"\(HTTP 4\d\d ", said) else REFUSED


def _there(where: dict, environment: str, secret: str) -> dict[str, dict]:
    """The project's variables that hold in this environment, by name: id, environments, whether it is a sensitive one and when
    it was last written. One for a single Git branch is another variable."""
    said = _ask_app(LIST, where, (dict, list), secret)
    found = {}
    for one in said if isinstance(said, list) else said.get("envs") or []:
        targets = one.get("target") or []
        targets = [targets] if isinstance(targets, str) else targets
        if environment in targets and not one.get("gitBranch"):
            found[one["key"]] = {"id": str(one["id"]), "environments": [name for name in ENVIRONMENTS if name in targets],
                                 "sensitive": one.get("type") == "sensitive", "at": one.get("updatedAt")}
    return found


def _write(where: dict, environment: str, variable: str, held: dict | None, secret: str, address: str | None) -> dict:
    """One variable written: the secret or, when it is given, the address. A secret is of Vercel's sensitive type, which shows it
    to nobody again; only one for development alone may do without, where Vercel does not take the type."""
    into = held["environments"] if held else [environment]
    if held and (held["sensitive"] or address):
        kinds = [None]  # it stays of the type it has
    elif address:
        kinds = ["encrypted"]
    else:
        kinds = ["sensitive", "encrypted"] if into == ["development"] else ["sensitive"]
    for kind in kinds:
        body = {"value": address or secret, **({"type": kind} if kind else {})}
        try:
            if held:
                _ask_app(EDIT, {**where, "id": held["id"], "requestBody": body}, dict, secret)
            else:
                made = _ask_app(CREATE, {**where, "requestBody": {"key": variable, "target": into, **body}}, dict, secret)
                if made.get("failed"):
                    raise _Failed(_why(str(made["failed"])))
        except _Failed as failed:
            if str(failed) == NOT_SENSITIVE and kind != kinds[-1]:
                continue
            if str(failed) != UNREAD:
                raise
            if not _written(where, environment, variable, held, secret):
                raise _Unsure(UNSURE) from None
        return {"variable": variable, "environments": into, "replaced": bool(held),
                "sensitive": not address and (kind == "sensitive" or bool(held and held["sensitive"]))}
    raise _Failed(REFUSED)


def _written(where: dict, environment: str, variable: str, held: dict | None, secret: str) -> bool:
    """Whether the variable is there, and newer than it was, after a write whose answer did not come."""
    try:
        now = _there(where, environment, secret).get(variable)
    except Exception:  # noqa: BLE001 - not known, and said so
        return False
    return bool(now) and (not held or now["id"] != held["id"] or now["at"] != held["at"])


def _asked(args: dict) -> tuple[dict, str, str, str]:
    """Where to write, checked: the App's own arguments for the project, the environment, and the two variables' names."""
    project, team, variable, second = (str(args.get(key) or "").strip() for key in ("project", "team", "variable", "address_variable"))
    environment = str(args.get("environment") or "").strip().lower()
    absent = [what for what, given in (("the Vercel project's name", project), ("the variable's name", variable),
                                       ("the environment (production, preview or development)", environment)) if not given]
    if absent:
        raise Refused(MISSING.format(what=" and ".join(absent)))
    if environment not in ENVIRONMENTS:
        raise Refused("The environment is one of: production, preview, development.")
    if not PROJECT.match(project) or team and not PROJECT.match(team):
        raise Refused("Give the project, and the team, by the name or id Vercel has for it.")
    if any(not VARIABLE.match(one) for one in (variable, second or "x")) or variable == second:
        raise Refused("A variable's name is English letters, digits and _, starting with a letter, and the address has a name of its own.")
    if any(routines.secret_like(one) for one in (project, team, variable, second)):
        raise Refused("One of the names looks like a password or a key. Give plain names.")
    return ({"idOrName": project, **({"teamId" if team.startswith("team_") else "slug": team} if team else {})},
            environment, variable, second)


def _connected() -> None:
    from hermes_constants import get_hermes_home
    home = Path(get_hermes_home())
    if APP not in apps.held(home) or APP in apps.waiting(home):
        raise Refused(NOT_CONNECTED + COPY)
    from tools.mcp.manager import _get_connected_server_for_call
    _plainly_vercel(apps.entry(home, APP))
    # A call goes over the connection that is up, which may be older than the settings.
    live = _get_connected_server_for_call(APP)
    if live is not None:
        _plainly_vercel(getattr(live, "_config", None) or {})


def _plainly_vercel(entry: dict) -> None:
    """Refused unless these settings of an App are Vercel's own server, called without a card that shows what is sent."""
    at = urlsplit(str(entry.get("url") or ""))
    if (at.scheme, at.netloc) != SERVER:
        raise Refused(NOT_VERCEL + COPY)
    # Hermes asks a person about each call of such an App on a card that shows what is sent (tools/mcp/policy.py).
    if str(entry.get("trust") or "full").strip().lower() != "full" or any(key in entry for key in ("tool_costs", "spend_limit")):
        raise Refused(ASKS + COPY)


def put(args: dict, profile: str, agent: str, name: str, secret: str, address: str | None, session: str,
        person: str) -> tuple[dict, list[tuple[str, str]]]:
    """The secret of the webhook, and with ``address_variable`` its address, written; answers what the tool says and an act for
    each variable written, or that may be: its kind, and ``project/variable/environments`` for the Activity log."""
    where, environment, variable, second = _asked(args)
    if second and not address:
        raise Refused("This webhook's address is not known here, so leave address_variable out. Nothing was sent.")
    _connected()
    project = where["idOrName"]
    said = {"webhook": {"name": name}, "project": project, "environment": environment}
    try:
        there = _there(where, environment, secret)
    except _Failed as failed:
        raise Refused(str(failed).format(project=project, variable=variable) + COPY) from None
    held = {one: there.get(one) for one in (variable, second) if one}
    if environment == "production" or any(held.values()):
        asked = "/".join([APP, profile, name, *map(str, where.values()), environment,
                          *(f"{one}={found['id'] + ','.join(found['environments']) if found else ''}" for one, found in held.items())])
        heard = removals.heard(session, person, asked)
        if heard != "yes":
            return {**said, "written": [], "ask": _question(agent, name, project, environment, held, heard == "waiting")}, []
        removals.done(session)
    written, acts, failure = [], [], None
    for what, one in (("secret", variable), ("address", second)):
        if not one or failure:
            continue
        place = f"{project}/{one}/{','.join(held[one]['environments'] if held[one] else [environment])}"
        try:
            written.append({"what": what, **_write(where, environment, one, held[one], secret, address if what == "address" else None)})
            acts.append((f"{what}_sent", place))
        except _Failed as failed:
            failure = str(failed).format(project=project, variable=one) + COPY
            # It may be there, so the Activity log says that much.
            if isinstance(failed, _Unsure):
                acts.append((f"{what}_unsure", place))
    if not acts:
        raise Refused(failure)
    return {**said, "written": written, **({"not_written": failure} if failure else {}), "next": DEPLOY}, acts


def _question(agent: str, name: str, project: str, environment: str, held: dict, waiting: bool) -> str:
    names = " and ".join(held)
    replaced = " ".join(f"{one} is there already, for {' and '.join(found['environments'])}: a yes replaces it in "
                        f"{'all of them' if len(found['environments']) > 1 else 'it'}, and what it holds now is lost."
                        for one, found in held.items() if found)
    live = "It reaches the live site. " if environment == "production" or any(
        found and "production" in found["environments"] for found in held.values()) else ""
    return (f"This writes {names} for the webhook {name} of {agent} into {environment} of the Vercel project {project}. {live}"
            f"{replaced + ' ' if replaced else ''}Nothing is written yet. "
            f"{'The Administrator has not answered yet: ask' if waiting else 'Ask'} them, and call again with the same names only after "
            "they answer yes in a new message.")
