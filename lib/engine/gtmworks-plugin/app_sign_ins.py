"""One sign-in of an App for every Agent an Administrator picked (#4449, ADR 0080), inside the Engine.

The Engine keeps a browser sign-in in each profile's own ``mcp-tokens`` folder (tools/mcp_oauth.py HermesTokenStorage), so
an App signed in for three Agents was three sign-ins, and a vendor that keeps only its latest client connection signed the
first two out. Here a sign-in's files are kept once, in ``mcp-tokens/shared`` of the Company's Engine, and each picked
Agent's own files are links to them. Nothing is a second copy: the Engine writes a renewed token through the link
(utils.atomic_replace follows it), another profile sees the change and loads it (tools/mcp_oauth_manager.py
``invalidate_if_disk_changed``), and the lock that lets one renewal run at a time (``<App>.json.refresh.lock``,
``acquire_refresh_fence``) is a link too, so two Agents renewing at one moment use the refresh token once between them.
docs/engine-probes/shared-app-sign-in.md measures it on the pinned Engine.

- **Which sign-in.** One for each App and address: two servers an Administrator added under one name (#2607) are two.
- **Who has it.** A profile whose lock is a link into the shared folder was picked: ``join`` makes the links and nothing
  else does, so an Agent nobody picked has no way to the sign-in. The link may be made before there is a sign-in; the
  Agent then waits, and gets the App with the others when one finishes.
- **A new sign-in** (``begin``) is the Engine's own (tools/connectors/mcp_oauth.py ``run_worker``), run in a
  folder made for it, never in the Agent's profile: the Engine starts by removing the sign-in of the place it runs in, so in
  the profile one that was left half way took the App from an Agent that had it. Once it has finished, ``share`` moves its
  files to the shared folder and links every Agent that has the App. One that does not finish is thrown away with its
  folder, and nothing an Agent works on was touched.
- **Files of a profile's own**, from a sign-in begun there by an earlier plugin and left, are links again as the Engine
  starts and at the Agent's next turn (``settle``); a sign-in the Agent made in its own Conversation, newer than the shared
  one, is shared the same way.
- **An Agent signed in on its own before this** keeps its files and works until the App is next connected or reconnected.
- **A token astray** in the Engine's own home, where a renewal made outside its profile wrote it (#4551), goes back to the
  sign-in it renewed as the Engine starts, before an App connects: ``bring_back``.
- **After a restore** the shared sign-ins are there and the links are not, as a backup holds none (ADR 0048): as the Engine
  starts, each goes back to the Agents that have its App on: ``give_back``.
- **Turned off, removed or deleted**, an Agent loses its links, and the others keep theirs. The files go with the last one.
  The Engine still holds the App in memory then, for minutes or until the Agent's next turn, and with no file to read it
  renewed what it held: the token came back as a file of the profile's own, and the others were left with a refresh token
  already used. An empty sign-in is left in the links' place (``_empty``), which is loaded and has nothing to renew, until
  the Engine starts again.

Nothing here returns, logs or copies a token or a key: an answer names profiles only."""
from __future__ import annotations

import contextlib
import fcntl
import hashlib
import json
import logging
import os
import re
import secrets
import shutil
import threading
import time
from pathlib import Path

logger = logging.getLogger(__name__)
# An App's name as gtmworks gives it (lib/app-catalogue.mjs appKey), and a Company's Agent's profile.
APP = re.compile(r"^[a-z][a-z0-9_-]{0,63}$")
PROFILE = re.compile(r"^(?:co|ag)-[0-9a-f]{32}$")
FOLDER = "mcp-tokens"
TOKEN = ".json"
# What a sign-in is on disk, beside its token: the registered client, the vendor's addresses, the mark of a vendor that takes no
# client-id document, and since v1 which vendor's server a client of the Company's own is for (HermesTokenStorage._state_paths).
FILES = (TOKEN, ".client.json", ".meta.json", ".cimd-off", ".client-binding.json")
LOCK = ".json.refresh.lock"
# What the Engine may leave beside them: a client it dropped as the vendor no longer knows it (poison_client_registration),
# and the lock of the last of them.
LEFT = (".client.json.bak", ".client-binding.lock")
# How long a renewal under way is waited for.
RENEWAL_SECONDS = 30.0
# How long a person has at the vendor: the Engine forgets a sign-in after fifteen minutes (_MCP_DASHBOARD_OAUTH_TTL), and the
# page that follows it stops then too. How long the vendor has to answer before there is a page to send the person to.
OPEN_SECONDS = 14 * 60.0
PAGE_SECONDS = 25.0
# The most sign-ins open at once in one Company; the one open longest makes room for the next.
MOST_OPEN = 24
# The folders the new sign-ins run in, each its own, beside the shared files.
APART = "apart"
# How long after its access token ended a sign-in in use may have been renewed: a connected App is asked every three minutes.
RENEWED_WITHIN = 600.0


def _root() -> Path:
    from hermes_constants import get_default_hermes_root
    return Path(get_default_hermes_root())


def home_of(profile: str, *, root: Path | None = None) -> Path:
    if not isinstance(profile, str) or not PROFILE.match(profile):
        raise ValueError("profile")
    home = Path(root or _root()) / "profiles" / profile
    if not home.is_dir():
        raise ValueError("profile")
    return home


def _homes(root: Path) -> list[Path]:
    homes = Path(root) / "profiles"
    return sorted(home for home in homes.iterdir() if PROFILE.match(home.name)) if homes.is_dir() else []


def _app(app: str) -> str:
    if not isinstance(app, str) or not APP.match(app):
        raise ValueError("app")
    return app


def _shared(root: Path) -> Path:
    return Path(root) / FOLDER / "shared"


def _at(sign_in: Path, ending: str) -> Path:
    return sign_in.with_name(f"{sign_in.name}{ending}")


def _entry(home: Path, app: str) -> dict | None:
    """The App in the profile's settings, or None where it is not there or switched off."""
    from hermes_cli.config import read_user_config_raw
    servers = (read_user_config_raw(home / "config.yaml") or {}).get("mcp_servers")
    entry = servers.get(app) if isinstance(servers, dict) else None
    return entry if isinstance(entry, dict) and entry.get("enabled") is not False else None


def _wanted(root: Path, home: Path, app: str) -> Path | None:
    """The shared sign-in the profile's App asks for, by its name and the address it is at in that profile's settings."""
    entry = _entry(home, app)
    if entry is None:
        return None
    address = hashlib.sha256(str(entry.get("url") or "").encode()).hexdigest()[:16]
    return _shared(root) / f"{app}.{address}"


def _held(root: Path, home: Path, app: str) -> Path | None:
    """The shared sign-in the profile's files are links to, or None for a profile nobody gave one."""
    lock = home / FOLDER / f"{app}{LOCK}"
    if not lock.is_symlink():
        return None
    target = Path(os.path.normpath(lock.parent / os.readlink(lock)))
    return target.with_name(target.name.removesuffix(LOCK)) if target.parent == _shared(root) else None


def _having(root: Path, sign_in: Path) -> list[Path]:
    app = sign_in.name.partition(".")[0]
    return [home for home in _homes(root) if _held(root, home, app) == sign_in]


def _own(home: Path, app: str) -> bool:
    """Whether the profile holds a sign-in of its own: a token that is a file, not a link, and not the empty one."""
    token = home / FOLDER / f"{app}{TOKEN}"
    return token.is_file() and not token.is_symlink() and not _is_empty(token)


@contextlib.contextmanager
def _fence(sign_in: Path):
    """The Engine's own renewal lock (tools/mcp_oauth.py acquire_refresh_fence: an flock on this file), so no file is moved
    while a renewal is between reading the refresh token and writing the new one."""
    lock = _at(sign_in, LOCK)
    lock.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    held = os.open(lock, os.O_RDWR | os.O_CREAT, 0o600)
    try:
        until = time.monotonic() + RENEWAL_SECONDS
        while True:
            try:
                fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= until:
                    raise TimeoutError("a renewal of the sign-in is still running") from None
                time.sleep(0.05)
        yield
    finally:
        os.close(held)


def _link(home: Path, app: str, sign_in: Path) -> None:
    """The profile's files made links to the shared ones, the lock first, each in one step: a reader never finds none."""
    folder = home / FOLDER
    folder.mkdir(mode=0o700, exist_ok=True)
    for ending in (LOCK, *FILES):
        made = folder / f".{app}{ending}.{secrets.token_hex(4)}"
        os.symlink(os.path.relpath(_at(sign_in, ending), folder), made)
        os.replace(made, folder / f"{app}{ending}")


def _publish(root: Path, home: Path, app: str, sign_in: Path) -> None:
    """The profile's own sign-in made the shared one: its files are moved, never copied. Each is given its second name
    before its first becomes a link, so the profile's Agent has its token all through."""
    # A sign-in the profile made on its own has a lock of its own, which its renewals still take.
    with contextlib.nullcontext() if _held(root, home, app) == sign_in else _fence(home / FOLDER / app):
        for ending in FILES:
            mine, theirs = home / FOLDER / f"{app}{ending}", _at(sign_in, ending)
            if mine.is_symlink():
                continue
            if mine.is_file():
                second = theirs.with_name(f".{theirs.name}.{secrets.token_hex(4)}")
                os.link(mine, second)
                os.replace(second, theirs)
            else:
                theirs.unlink(missing_ok=True)
        _link(home, app, sign_in)


def _token(path: Path) -> dict:
    try:
        held = json.loads(path.read_text(encoding="utf-8"))
        return held if isinstance(held, dict) else {}
    except (OSError, ValueError):
        return {}


# What an Agent that lost an App has in place of its sign-in: no token, and a client that is none, so a process that still
# holds the App registers no new one either.
EMPTY = {TOKEN: {"access_token": "", "token_type": "Bearer", "expires_in": 0, "expires_at": 0},
         ".client.json": {"client_id": "signed-out", "redirect_uris": ["http://127.0.0.1/"]}}


def _is_empty(token: Path) -> bool:
    return not _token(token).get("access_token")


def _empty(home: Path, app: str) -> None:
    """The profile's sign-in taken away: every file of it, with the empty one in the place of one there was."""
    signed = (home / FOLDER / f"{app}{TOKEN}").exists()
    for ending in (*FILES, *LEFT, LOCK):
        file = home / FOLDER / f"{app}{ending}"
        if signed and ending in EMPTY:
            made = file.with_name(f".{file.name}.{secrets.token_hex(4)}")
            made.write_text(json.dumps(EMPTY[ending]), encoding="utf-8")
            os.replace(made, file)
        else:
            file.unlink(missing_ok=True)


def _newer(mine: Path, theirs: Path) -> bool:
    """Whether a picked profile's own token is a sign-in made since the shared one, and not that one put back: the Engine
    writes when each access token ends, so of two different ones the later ending is the later made. A vendor that gives
    no end gives a token that is not renewed, so a different one is another sign-in."""
    own, shared = _token(mine), _token(theirs)
    if not shared:
        return True
    if not own or own.get("access_token") == shared.get("access_token"):
        return False
    ends, other = own.get("expires_at"), shared.get("expires_at")
    return ends > other if isinstance(ends, (int, float)) and isinstance(other, (int, float)) else True


def _settle(root: Path, home: Path, app: str, sign_in: Path) -> None:
    if _own(home, app) and _newer(home / FOLDER / f"{app}{TOKEN}", _at(sign_in, TOKEN)):
        _publish(root, home, app, sign_in)
    else:
        _link(home, app, sign_in)


class _Open:
    """A sign-in a person has open at the vendor: the Engine's own flow, the folder it runs in, and whose it is."""
    def __init__(self, flow, root: Path, app: str, profile: str, sign_in: Path, place: Path):
        self.flow, self.root, self.app, self.profile, self.sign_in = flow, root, app, profile, sign_in
        self.place = place

    def end(self) -> None:
        """As the Engine's own cancel ends it. What it still comes to is thrown away with its folder."""
        self.flow.mark_error("Cancelled by user", cancelled=True)
        if self.flow.status == "approved":
            self.forget()

    def forget(self) -> None:
        with _opening:
            _open.pop(self.flow.flow_id, None)
        shutil.rmtree(self.place, ignore_errors=True)


# The open sign-ins, by the Engine's name of each. They live in the dashboard's process, as the Engine's own do.
_open: dict[str, _Open] = {}
_opening = threading.RLock()


def _of(app: str, profile: str) -> list[_Open]:
    with _opening:
        return [one for one in _open.values() if (one.app, one.profile) == (app, profile)]


# Where the Engine's sign-in flow is: in v1 and in the release before.
FLOWS = ("tools.mcp.auth.flows", "tools.mcp_dashboard_oauth")


def _beside(name: str):
    """A module beside this one: the dashboard and the tests load this file alone, outside the plugin's package."""
    import importlib.util
    import pathlib
    spec = importlib.util.spec_from_file_location(f"gtmworks_plugin_{name}", pathlib.Path(__file__).with_name(f"{name}.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _flow(**given):
    """The Engine's flow as a person at a browser needs it. It waits as long as gtmworks's page follows it, holding no
    thread of the loop that every App of this process shares; and one refused at the vendor has ended at once, where the
    Engine would begin it three times more."""
    DashboardOAuthFlow = _beside("engine_moved").name("DashboardOAuthFlow", *FLOWS)

    class SignIn(DashboardOAuthFlow):
        async def wait_for_callback(self, timeout: float = OPEN_SECONDS):
            import asyncio
            until = time.monotonic() + OPEN_SECONDS
            while not self._callback_ready.is_set() and time.monotonic() < until:
                await asyncio.sleep(0.2)
            return await super().wait_for_callback(0.01)

        def deliver_callback(self, *, code, state, error, iss=None) -> None:
            super().deliver_callback(code=code, state=state, error=error, iss=iss)
            if error or not code:
                self.mark_error(f"OAuth authorization failed: {error or 'no code'}", cancelled=True)

    # The pinned release's flow no longer keeps the profile it is of: its folder says it (tools/mcp/auth/flows.py).
    return SignIn(**{name: value for name, value in given.items() if name in getattr(SignIn, '__dataclass_fields__', given)})


def begin(app: str, profile: str, cfg: dict, *, root: Path | None = None):
    """A new sign-in of the App for an Agent that has it on, ``cfg`` its settings: the Engine's flow, whose page the person
    is sent to. One already open for the same Agent and App gives way to it."""
    import hermes_cli.web_routers.mcp as engine
    root, app = Path(root or _root()), _app(app)
    sign_in = _wanted(root, home_of(profile, root=root), app)
    back = (cfg.get("oauth") or {}).get("redirect_uri")
    if sign_in is None or not cfg.get("url") or not back:
        raise ValueError("the App is not on in the profile")
    engine._gc_mcp_oauth_flows()
    place = _shared(root) / APART / secrets.token_hex(8)
    place.mkdir(mode=0o700, parents=True)
    one = _Open(_flow(flow_id=secrets.token_urlsafe(24), server_name=app, profile=profile,
                      hermes_home=_beside("engine_moved").sign_in_home(place, home_of(profile, root=root)), redirect_uri=back),
                root, app, profile, sign_in, place)
    with _opening:
        for left in list(_open.values()):
            if left.flow.flow_id not in engine._mcp_oauth_flows:
                left.end()
                left.forget()
        for left in _of(app, profile) or list(_open.values())[:-(MOST_OPEN - 1)]:
            left.end()
        _open[one.flow.flow_id] = one
    with engine._mcp_oauth_flows_lock:
        engine._mcp_oauth_flows[one.flow.flow_id] = one.flow
    # The Engine bounds the whole sign-in by this setting too. It is given to this one and written nowhere. A catalogue App
    # with a client of the Company's own (Asana) names a port of the Engine's machine for the vendor to come back to, and the
    # Engine then listens there and not to the answer gtmworks hands on (tools/mcp_oauth.py _configure_callback_port).
    oauth = {name: value for name, value in cfg["oauth"].items() if name not in ("redirect_host", "redirect_port")}
    cfg = {**cfg, "auth": "oauth", "oauth": {**oauth, "timeout": OPEN_SECONDS}}
    threading.Thread(target=_work, args=(one, cfg), daemon=True, name=f"app-sign-in-{app}").start()
    return one.flow


@contextlib.contextmanager
def _connecting(one: _Open):
    """The sign-in told to the Engine as a connection being made. Every test of an App ends by stopping the loop that all
    of this process's connections run on, when none is there or being made (tools/mcp_tool_loop.py ``_stop_mcp_loop``), and
    the Engine's own sign-in does not say that it is one: whoever opened Settings › Apps ended every sign-in that a person
    still had open."""
    runtime = _beside("engine_moved").app_runtime()
    key = (str(one.place), one.app)
    with runtime.lock:
        runtime.connecting.add(key)
    try:
        yield
    finally:
        with runtime.lock:
            runtime.connecting.discard(key)


def _work(one: _Open, cfg: dict) -> None:
    """The Engine's own worker. A sign-in it finished is every Agent's at once, whoever still follows it."""
    from tools.mcp_oauth_manager import get_manager
    try:
        with _connecting(one):
            _beside("engine_moved").run_sign_in(one.flow, one.place, cfg)
        if one.flow.status == "approved":
            share(one.app, one.profile, root=one.root)
    except Exception:  # noqa: BLE001 - its folder is kept: gtmworks asks for the share itself, and says what came of it
        logger.warning("gtmworks: a finished sign-in of App %s was not shared", one.app, exc_info=True)
    finally:
        get_manager().evict(one.app, hermes_home=one.place)
        if one.flow.status != "approved":
            one.forget()


def clear_apart(*, root: Path | None = None) -> None:
    """The folders of sign-ins that were open when the dashboard stopped. It is asked as it starts, when none is open."""
    shutil.rmtree(_shared(Path(root or _root())) / APART, ignore_errors=True)


def _clear(home: Path, app: str) -> None:
    for ending in (*FILES, *LEFT, LOCK):
        (home / FOLDER / f"{app}{ending}").unlink(missing_ok=True)


def _tidy(root: Path, sign_in: Path | None) -> None:
    """A shared sign-in no Agent has any more, removed."""
    if sign_in is None:
        return
    with _fence(sign_in):
        if not _having(root, sign_in):
            for ending in (*FILES, LOCK):
                _at(sign_in, ending).unlink(missing_ok=True)


def join(app: str, profiles: list[str], *, root: Path | None = None) -> dict:
    """The picked profiles, which have the App on, given its sign-in: the shared one, else the newest an Agent with the
    App on made on its own, which becomes the shared one. ``shared`` says whether each has one now; with none, they wait
    for the next that finishes."""
    root, app = Path(root or _root()), _app(app)
    homes = [home_of(profile, root=root) for profile in profiles]
    wanted = {home: _wanted(root, home, app) for home in homes}
    if None in wanted.values():
        raise ValueError("the App is not on in the profile")
    before = [_held(root, home, app) for home in homes]
    for sign_in in dict.fromkeys(wanted.values()):
        with _fence(sign_in):
            if not _at(sign_in, TOKEN).is_file():
                alone = [home for home in _homes(root) if _own(home, app) and _wanted(root, home, app) == sign_in]
                if alone:
                    _publish(root, max(alone, key=lambda home: (home / FOLDER / f"{app}{TOKEN}").stat().st_mtime), app, sign_in)
            for home in homes:
                if wanted[home] == sign_in:
                    if _held(root, home, app) == sign_in:
                        _settle(root, home, app, sign_in)
                    else:
                        _link(home, app, sign_in)
    for sign_in in {one for one in before if one is not None} - set(wanted.values()):
        _tidy(root, sign_in)
    return {"shared": all(_at(sign_in, TOKEN).is_file() for sign_in in wanted.values()), "profiles": [home.name for home in homes]}


def share(app: str, profile: str, *, root: Path | None = None) -> dict:
    """A sign-in that finished for one Agent, given to every Agent that has the App: the picked ones, and one signed in on
    its own before, whose sign-in the vendor may have ended with this one. Asked again, it changes nothing. Answers the
    profiles that have it."""
    root, app = Path(root or _root()), _app(app)
    home = home_of(profile, root=root)
    sign_in = _wanted(root, home, app)
    if sign_in is None:
        raise ValueError("the App is not on in the profile")
    with _fence(sign_in):
        finished = [one for one in _of(app, profile) if one.flow.status == "approved" and one.sign_in == sign_in]
        if finished:
            _publish(root, finished[-1].place, app, sign_in)
            for one in finished:
                one.forget()
        elif _own(home, app):
            _publish(root, home, app, sign_in)
        if _at(sign_in, TOKEN).is_file():
            for other in _homes(root):
                if other == home or _held(root, other, app) == sign_in or _own(other, app) and _wanted(root, other, app) == sign_in:
                    _link(other, app, sign_in)
        return {"shared": _at(sign_in, TOKEN).is_file(), "profiles": [other.name for other in _having(root, sign_in)]}


def leave(app: str, profiles: list[str], *, root: Path | None = None) -> dict:
    """The profiles' sign-in files removed, and the shared ones with the last Agent that had them. A profile made to sign
    in on its own before this, or no longer there, is asked the same."""
    root, app = Path(root or _root()), _app(app)
    if not all(isinstance(profile, str) and PROFILE.match(profile) for profile in profiles):
        raise ValueError("profile")
    for home in [Path(root) / "profiles" / profile for profile in profiles]:
        for one in _of(app, home.name):
            one.end()
        sign_in = _held(root, home, app)
        # A renewal under way ends first, so it writes to the file it read and never makes a new one here.
        with _fence(sign_in) if sign_in else contextlib.nullcontext():
            _empty(home, app)
        _tidy(root, sign_in)
    return {"profiles": list(profiles)}


def prune(*, root: Path | None = None) -> None:
    """Every shared sign-in with no Agent left, removed: a deleted Agent's links went with its profile."""
    root = Path(root or _root())
    for lock in list(_shared(root).glob(f"*{LOCK}")):
        _tidy(root, lock.with_name(lock.name.removesuffix(LOCK)))


def settle(home, *, root: Path | None = None) -> None:
    """At the start of a turn, and as the Engine starts: a picked profile whose files are its own again, after a sign-in in
    its Conversation, or that has none, after one an earlier plugin left half way, has links again before a tool is called."""
    home = Path(str(home))
    if home.parent.name != "profiles" or not PROFILE.match(home.name):
        return
    root = Path(root or home.parent.parent)
    for lock in list((home / FOLDER).glob(f"*{LOCK}")):
        app = lock.name.removesuffix(LOCK)
        token = home / FOLDER / f"{app}{TOKEN}"
        sign_in = _held(root, home, app) if APP.match(app) and not token.is_symlink() else None
        if sign_in is None:
            continue
        with _fence(sign_in):
            if not token.is_symlink():
                _settle(root, home, app, sign_in)


def give_back(*, root: Path | None = None) -> None:
    """Every shared sign-in that no Agent has, given again to the Agents that have its App on and none of their own. A backup
    holds no link (ADR 0048), so after a restore the sign-in is there and nothing says whose it is. Nothing else leaves one
    so: an Agent has its links from the moment it is picked, and the last one to lose them takes the sign-in along."""
    root = Path(root or _root())
    for lock in list(_shared(root).glob(f"*{LOCK}")):
        sign_in = lock.with_name(lock.name.removesuffix(LOCK))
        app = sign_in.name.partition(".")[0]
        try:
            with _fence(sign_in):
                if not _at(sign_in, TOKEN).is_file() or _having(root, sign_in):
                    continue
                given = [home for home in _homes(root) if not _own(home, app) and _wanted(root, home, app) == sign_in]
                for home in given:
                    _link(home, app, sign_in)
            if given:
                logger.info("gtmworks: the sign-in of App %s was given back to %d Agents after a restore", app, len(given))
        except Exception:  # noqa: BLE001 - the other Apps' are still given back; this one is tried at the next start
            logger.warning("gtmworks: the sign-in of App %s was not given back", app, exc_info=True)


def _renewed_by(root: Path, app: str, astray: Path) -> Path | None:
    """The token file of the sign-in a token in the Engine's own home renewed, or None when it is not certain which. The one
    with its refresh token, where the vendor keeps it. Else the only one whose access token ended in the time before that
    renewal and that was not written since, when it ended before the first renewal written there, which made the lock
    beside it. A profile with the App on must have it, from the same vendor."""
    token, written = _token(astray), astray.stat().st_mtime
    lock = astray.with_name(f"{app}{LOCK}")
    first = min(written, lock.stat().st_mtime) if lock.is_file() else written
    files = {home: Path(os.path.realpath(home / FOLDER / f"{app}{TOKEN}")) for home in _homes(root)}
    signed = {path: own for path in set(files.values()) if (own := _token(path)).get("refresh_token")}
    could = [path for path, own in signed.items() if own["refresh_token"] == token.get("refresh_token")]
    if not could and token.get("refresh_token"):
        # A second of room: the end the Engine writes is a moment later than the one it goes by.
        could = [path for path, own in signed.items() if isinstance(own.get("expires_at"), (int, float))
                 and first - RENEWED_WITHIN <= own["expires_at"] <= written + 1 and path.stat().st_mtime <= written]
        if len(could) == 1 and signed[could[0]]["expires_at"] > first + 1:
            return None
    if len(could) != 1 or not any(path == could[0] and _entry(home, app) for home, path in files.items()):
        return None
    issuers = {one["hermes_issuer"] for one in (token, signed[could[0]]) if one.get("hermes_issuer")}
    return could[0] if len(issuers) < 2 else None


def bring_back(*, root: Path | None = None) -> None:
    """As the Engine starts, before it connects an App: every picked profile's links made again where they are gone
    (``settle``), the empty sign-ins (``_empty``) removed, as no process holds an App that was turned off, and every token of
    an App in the Engine's own home that renewed a profile's sign-in, moved to that sign-in, whose own refresh token the
    vendor may take no more. One is left alone when it is not certain whose it is, or the Engine has the App itself."""
    root = Path(root or _root())
    for home in _homes(root):
        try:
            for token in list((home / FOLDER).glob(f"*{TOKEN}")):
                if APP.match(app := token.name.removesuffix(TOKEN)) and not token.is_symlink() and _token(token) == EMPTY[TOKEN]:
                    _clear(home, app)
            settle(home, root=root)
        except Exception:  # noqa: BLE001 - the other Agents' are still made; this one is tried at its next turn
            logger.warning("gtmworks: an App's sign-in was not shared again", exc_info=True)
    for astray in list((root / FOLDER).glob(f"*{TOKEN}")):
        app = astray.name.removesuffix(TOKEN)
        if not APP.match(app):
            continue
        try:
            _bring_back(root, app, astray)
        except Exception:  # noqa: BLE001 - the other Apps' are still brought back; this one is tried at the next start
            logger.warning("gtmworks: a renewed sign-in of App %s was not brought back", app, exc_info=True)


def _bring_back(root: Path, app: str, astray: Path) -> None:
    from hermes_cli.config import read_user_config_raw
    if app in ((read_user_config_raw(root / "config.yaml") or {}).get("mcp_servers") or {}):
        return
    with _fence(root / FOLDER / app):
        renewed = _renewed_by(root, app, astray) if astray.is_file() else None
        if renewed is None:
            return
        with _fence(renewed.with_name(renewed.name.removesuffix(TOKEN))):
            if _newer(astray, renewed):
                os.replace(astray, renewed)
                logger.info("gtmworks: a renewed sign-in of App %s was brought back to its Agent", app)
            _clear(root, app)
