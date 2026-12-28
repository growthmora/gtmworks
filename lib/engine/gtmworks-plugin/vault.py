"""The Company's saved sign-ins, filled on an Agent's Screen by Hermes's ``browser_vault`` (#5402, ADR 0098).

The tool, the store with its key, the choice of the fields, the check of the site and the questions it asks a person are
Hermes's (tools/browser_vault_tool.py, agent/vault_store.py). Three things are said here:

- **The page** is the one in front on the Agent's Screen (screen_page.py), as an Agent has no other browser (ADR 0042).
- **One vault for the Company.** Hermes keeps a vault for each profile. Here each Agent's ``vault`` folder is a link to the
  Engine's own, so an Agent uses what was saved with another, and one made later has them all. A Company has an Engine of its
  own, so no other Company has a way to it; the work sandbox has none either. A backup holds no link (ADR 0048): it is made
  again as the Engine starts (``share``).
- **Sign-ins only**, and one word is enough. Payment cards, addresses and outside password managers are not offered. A person
  who pressed "Not now", or did not answer in time, is not asked again in that Turn.

Hermes's other browser tools stay off: they are registered here as never there (``register``), and the managed
configuration refuses each by name besides (scripts/engine-managed.yml ``approvals.tools``).

Nothing here returns, logs or keeps a password or a code."""
from __future__ import annotations

import json
import logging
import os
import shutil
import time
from pathlib import Path
from urllib.parse import urlsplit

from . import screen_page

logger = logging.getLogger(__name__)
TOOL = "browser_vault"
OFF = ("browser_exec", "browser_cdp", "browser_dialog")
ACTIONS = ("list", "fill", "save_login", "enter_code")
ASKS = ("save_login", "enter_code")
SCHEMA = {
    "name": TOOL,
    "description": (
        "Fill the Company's saved sign-ins on the page in front in the browser on your Screen. A password or a code never enters "
        "the conversation. Open the site's sign-in page on your Screen first. Actions: list (call it first: the saved "
        "sign-ins, each with its handle and the site it is for); fill (handle: writes the name and the password, only on "
        "the site the sign-in was saved for); save_login (none is saved for this site: a box in the chat asks an "
        "Administrator for it, and it is saved for the Company and filled); enter_code (the page asks for a one-time code: a "
        "box in the chat asks the person for it). After a fill, submit the form yourself. Never ask for a password or a "
        "code in a message. After save_declined, code_declined, prompt_unavailable or nobody_here, do not ask again in this turn."),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": list(ACTIONS)},
            "handle": {"type": "string", "description": "fill: a handle from list."},
        },
        "required": ["action"],
    },
}
PERSON = ("A person has control of your Screen, so nothing was read or filled there. Wait until they hand it back, or tell them "
          "what you need.")
NONE_SAVED = "No sign-in is saved. On a site's sign-in page, call save_login: a box in the chat asks for it."
NO_SITE = ("The page in front on your Screen is not a site's. Open the site's sign-in page there, see that it has loaded, then "
           "call this again.")
UNKNOWN = "No saved sign-in has this handle. Call list for the ones there are."
ONLY = "Use list, fill, save_login or enter_code."
CLOSED = ("The person did not give it when asked in this turn. Do not ask again in this turn: do what you can without it, and "
          "say what waits for it. Name only two ways on: this box when they ask you again, or the person signing in on your "
          "Screen; never offer to take it in a message.")
DECLINED = "The person pressed \"Not now\". " + CLOSED.partition(". ")[2]
UNSAVED = "The sign-in could not be saved, so nothing was filled. Tell the person, and call save_login again when they ask you to."
SAVED = " The sign-in was saved: fill it with its handle from list once you can."
# Hermes ends a box after 180 seconds. One that closed sooner with no answer had nobody left to see it: it closes at once when no
# page has the chat open, and as the last one leaves.
WAITED_S = 170
# The sessions whose Turn of now asked a person who gave nothing.
_closed: set[str] = set()


def began(session: str) -> None:
    """A new Turn may ask again."""
    _closed.discard(session)


def _answer(kind: str, error: str, **more) -> str:
    return json.dumps({"success": False, "error_type": kind, "error": error, **more}, ensure_ascii=False)


def _missing(action: str, site: str) -> str:
    what = "one-time code" if action == "enter_code" else "sign-in"
    return (f"{site} needs a {what}, and nobody is here to give it. Do what you can without it, and say in your answer that the "
            f"{what} for {site} is missing" + ("." if action == "enter_code" else
            ": an Administrator can save it in the box you open when they ask you, in a chat, to sign in there.")
            + " Never offer to take it in a message.")


def _late(site: str) -> str:
    return (f"The box in the chat for {site} closed with no answer. " + CLOSED.partition(". ")[2])


def _site(page) -> str:
    """The site in front, as Hermes names one. A page of the browser's own, a site that could not be reached, is none."""
    from agent.vault_store import normalize_origin
    address = str(page.run("window.location.href"))
    if not address.startswith(("https://", "http://")):
        raise screen_page.NoPage(NO_SITE)
    return normalize_origin(address)


def _logins() -> list:
    from agent.vault_store import get_vault_store
    return [meta for meta in get_vault_store().list_items() if meta.kind == "login"]


def _listed() -> str:
    items = [{"handle": meta.id, "site": meta.origin, "name": meta.identifier} for meta in _logins()]
    return json.dumps({"success": True, "items": items, **({} if items else {"hint": NONE_SAVED})}, ensure_ascii=False)


def _only_newest(handle: str) -> None:
    """A sign-in saved again, its password changed, is the one there is: Hermes adds it beside the old one. A label
    an Administrator gave the old one in Settings (#5403) stays; one saved in a chat has its site's host for a label."""
    from agent.vault_store import get_vault_store
    logins = _logins()
    new = next((meta for meta in logins if meta.id == handle), None)
    for old in logins:
        if new and old.id != new.id and (old.origin, old.identifier) == (new.origin, new.identifier):
            get_vault_store().remove_item(old.id)
            if old.label and old.label != urlsplit(old.origin).netloc:
                get_vault_store().update_item(new.id, label=old.label)


def _someone_can_answer(action: str) -> bool:
    """Whether a person can be asked in this Turn, as Hermes tells it."""
    from agent.vault_backends import unlock
    prompt = unlock.get_save_login_prompt_callback() if action == "save_login" else unlock.get_code_prompt_callback()
    return prompt is not None and unlock.can_prompt_here(prompt)


def used(hermes, args: dict, **kwargs) -> str:
    """One call of the tool: Hermes's own handler (``hermes``) on the Screen's page, for the four actions there are."""
    from bots.desktop import lease

    action, handle = str(args.get("action") or ""), str(args.get("handle") or "")
    if action not in ACTIONS:
        return _answer("unknown_action", ONLY)
    if action == "list":
        return _listed()
    if action == "fill" and handle not in {meta.id for meta in _logins()}:
        return _answer("unknown_handle", UNKNOWN)
    session = str(kwargs.get("session_id") or "")
    if action in ASKS and session in _closed:
        return _answer("asked_already", CLOSED)
    if lease.human_holds():
        return _answer("human_has_control", PERSON)
    site, before = "", {meta.id for meta in _logins()}

    def ended(kind: str, error: str) -> str:
        # One saved before the page was lost stays saved, whatever became of the fill.
        new = next((meta.id for meta in _logins() if meta.id not in before), "") if action == "save_login" else ""
        if not new:
            return _answer(kind, error)
        _only_newest(new)
        return _answer(kind, error + SAVED, saved=True, site=site)

    try:
        with screen_page.held() as page:
            site = _site(page) if action in ASKS else ""
            if action in ASKS and not _someone_can_answer(action):
                return _answer("nobody_here", _missing(action, site), site=site)
            began_at = time.monotonic()
            said = hermes({"action": action, "handle": handle, "target": "browser"}, **kwargs)
    except screen_page.NoPage as none:
        return ended("no_page", str(none))
    except lease.HumanHasControl:
        return ended("human_has_control", PERSON)
    except Exception as error:  # noqa: BLE001 - its text could quote what the page was sent
        logger.warning("gtmworks: the Screen's page did not answer: %s", type(error).__name__)
        return ended("no_page", screen_page.NO_BROWSER)
    if lease.human_holds():
        return ended("human_has_control", PERSON)
    return _told(action, site, session, said, time.monotonic() - began_at)


def _told(action: str, site: str, session: str, said: str, took: float) -> str:
    """Hermes's answer, its words for its own app and command line changed to what there is here."""
    answer = json.loads(said)
    kind = answer.get("error_type")
    if action == "save_login" and answer.get("success"):
        _only_newest(str(answer.get("handle") or ""))
    if kind in ("save_declined", "code_declined", "prompt_unavailable"):
        _closed.add(session)
        if kind == "prompt_unavailable" and took < WAITED_S:
            return _answer("nobody_here", _missing(action, site), site=site)
        return _answer(kind, _late(site) if kind == "prompt_unavailable" else DECLINED, site=site)
    if kind == "save_failed":
        return _answer(kind, UNSAVED, site=site)
    # The site, for the line the chat keeps of the box; and never the name that was typed there.
    return json.dumps({**{key: value for key, value in answer.items() if key != "identifier"}, "site": site}, ensure_ascii=False) if site else said


def share(home: Path, root: Path) -> None:
    """The Agent's vault is the Company's. One it had of its own, saved in the Owner's Hermes dashboard, is added to it."""
    own, company = home / "vault", root / "vault"
    if home == root or own.is_symlink():
        return
    company.mkdir(mode=0o700, exist_ok=True)
    if own.is_dir():
        from agent.vault_store import VaultStore
        for meta, secret in VaultStore(own).snapshot().values() if (own / "vault.json.enc").is_file() else ():
            named = {"identifier_type": meta.identifier_type, "identifier": meta.identifier} if meta.kind == "login" else {}
            VaultStore(company).add_item(meta.kind, meta.label, {**secret, **named}, origin=meta.origin)
        shutil.rmtree(own)
    own.symlink_to(os.path.relpath(company, home))


def register(ctx, home) -> None:
    import tools.browser_vault_tool  # noqa: F401 - Hermes registers its own handler as it is read
    from hermes_constants import get_default_hermes_root
    from tools.registry import registry

    share(Path(home()), Path(get_default_hermes_root()))
    ctx.register_browser_page_backend(screen_page.backend())
    hermes = tools.browser_vault_tool._handle_vault
    for name in OFF:
        there = registry.get_entry(name)
        if there:
            ctx.register_tool(name=name, toolset="browser", schema=there.schema, override=True, check_fn=lambda: False,
                              handler=lambda args, **_kwargs: _answer("not_here", "This tool is not here. Work in the browser on your Screen."))
    ctx.register_tool(name=TOOL, toolset="gtmworks", schema=SCHEMA, override=True, description=SCHEMA["description"],
                      handler=lambda args, **kwargs: used(hermes, args if isinstance(args, dict) else {}, **kwargs))
