"""One call that answers many of the Engine's own read routes at once (#2478).

A Settings part reads every Agent's profile: its settings, keys, model options, image backend, sign-ins or apps. The
Engine's dashboard answers each of those for one profile per request, so a Company of 19 Agents took about a hundred
calls, a few at a time, and a part waited 10 to 18 seconds. gtmworks asks this route instead, once per part, with the
list of the Engine's read routes it needs; each is answered inside the Engine, by the Engine's own route, with no
network between (the dashboard's application called in process), so every answer is the one the same request over HTTP
would have been, status and body. A part reads the Engine's answers exactly as it read the single ones.

Only the read routes in ALLOWED are answered, each as a plain GET with at most the query parameters named there (but for
the one reveal below): nothing that writes, no route of the plugin's own but those that read a profile's usage
(usage_outcomes.py), its subscription accounts and its accounts' states (account_states.py), and the routes' own answers hold only previews of a secret. The one
reveal a batch carries is a profile's key and address for a provider that lists its own models (REVEALED, #2499): the Models page reads the list a key is served from the provider (lib/served-models.mjs), and asking
the Engine for each profile's key and address one call at a time grew with the number of profiles. It is named as
`/api/env/reveal?profile=<name>&key=<variable>` and answered as the Engine's own reveal route (POST /api/env/reveal)
answers, status and body, from the profile's .env read by the Engine's own `load_env` under the Engine's own profile
scope (`reveal`, given that read by dashboard/plugin_api.py). Not through the route itself: it admits five reveals per 30
seconds for the whole process (v0.23.0 hermes_cli/web_routers/config_env.py `_REVEAL_MAX_PER_WINDOW`), a guard for the
browser's session token, so a batch of a Company's 19 profiles came back with 33 of its 38 reveals refused (429), every
Settings part that read a served list read it as unread, and the browser asked again after 3, 10 and 30 seconds (#2478,
measured on the pinned image). This route is behind the Engine's own key and reveals only REVEALED.
The requests run at most LIMIT at a time across every batch asked of this process, so no number of batches holds every
worker of the dashboard. The routes are mostly the dashboard's own work in this one Python process: a profile's model
options take about 70 ms alone, and 19 of them took 1.2 s one at a time, 1.9 s two at a time, 2.4 s four at a time and
3.3 s eight at a time (#2478, the pinned image with 19 profiles), so few at once is faster, not slower. The batches asked
together take turns for those places, one route of each in rotation (`_Turns`): a Settings page asks several parts at once,
and with one queue in the order asked, a part of one profile (the keys) waited 22 s behind the parts of every profile asked
just before it (#3266); in turns it is answered after a few of their routes, and the larger ones end when they would have.

A few at once is for the routes that work, not for one that waits: a model list whose provider does not answer uses none of
this process, and two of them held both places while every other route of every part waited (22 s for the keys, which need no
model list, on the pinned image with 11 profiles). A route still running after PATIENCE gives its place to the next one and
runs on, and no more than SAME of its kind are asked meanwhile, so the model lists that wait on one provider leave the places
to the other routes. SECONDS is when its answer is a 504, whatever the route does: most of these routes run on a worker
thread, which nothing can stop, and waiting for the cancelled one to end held the place for as long as the provider took. It
is counted until its thread really ends, and its path is not asked again before that: its answer is a 504 at once.
And the answers are sent as they land (`stream`, one JSON line each) to a caller that accepts that, so a part is given its
own routes when they are answered, not when the last route of the call is.

This module needs no web framework: `read` is given the function that makes one request (dashboard/plugin_api.py gives
it the dashboard's application), so it is tested alone."""
from __future__ import annotations

import asyncio
import json
import re
import time
import weakref
from collections import deque
from typing import AsyncIterator, Awaitable, Callable
from urllib.parse import parse_qs, urlsplit

# How many routes one call may name, and how many are asked of the Engine's own application at once.
MAX = 600
LIMIT = 2
# How long one route may take, from the moment it holds one of the LIMIT places, before its answer is a 504; the others are
# still answered. The web side gives the whole call 20 s (lib/engine/read-batch.mjs `deadline`), so SECONDS must be well under
# that: at most half (tests/plugin-profile-reads.test.mjs says so). SAME stalled routes of a kind end together after SECONDS
# and the next ones wait a wave; what has not come when the web side's time ends is lost to that read alone. With the 20 s a route had before (#2521), the web side gave up first on one
# stalled route, dropped the healthy answers and marked the listener slow.
SECONDS = 8.0
# After how long a route that holds a place is taken to be waiting, not working, and gives the place to the next one: well
# over the slowest healthy route measured on the pinned image (the env table's first read, about 300 ms). At most LATE
# routes run on so at once, and at most SAME of one kind run at all while one of them is late.
PATIENCE = 1.0
LATE = 2
SAME = 2
# How many routes of one kind may run on past SECONDS beside the places. Most share the dashboard's few worker threads
# (asyncio's own pool, processors + 4) with every other request; the model list, the one that asks the network, runs on
# Starlette's pool of 40. A route past that number keeps its place until it ends. HELD is how long its path is not asked again.
LEFT = {"/api/model/options": 12}
LEFT_OTHER = 2
HELD = 60.0
# The toolset pickers' own reads: about 30 ms of this process each, where a profile's settings take 4 to 9, and each is
# shown by one row of a screen. They start only while no batch waits for any other route, so asked beside the parts a person
# waits for first, they come after them.
LAST = frozenset(f"/api/tools/toolsets/{name}/config" for name in ("image_gen", "video_gen", "web"))

_PROFILE = r"profile=[a-z0-9][a-z0-9_-]{0,63}"
# The variables a batch may reveal: the key and the address of each provider that lists its own models
# (lib/served-models.mjs; tests/plugin-profile-reads.test.mjs holds the two lists equal).
REVEALED = ("OPENCODE_GO_API_KEY", "OPENCODE_GO_BASE_URL")
# The read routes gtmworks's Settings parts use (lib/engine/read-paths.mjs), each with its own query forms, and one Skill's
# SKILL.md, which the Skills page reads for each Skill's own title (#2039).
ALLOWED = re.compile(
    r"^/api/(?:"
    rf"config(?:/schema)?(?:\?{_PROFILE}(?:&include_defaults=false)?)?"
    r"|config/defaults"
    rf"|env(?:\?{_PROFILE})?"
    rf"|model/(?:options|moa)(?:\?{_PROFILE})?"
    rf"|tools/toolsets/(?:image_gen|video_gen|web)/config(?:\?{_PROFILE})?"
    rf"|providers/oauth(?:\?{_PROFILE})?"
    rf"|credentials/pool(?:\?{_PROFILE})?"
    rf"|mcp/catalog(?:\?{_PROFILE})?"
    rf"|skills(?:\?{_PROFILE})?"
    rf"|skills/content\?{_PROFILE}&name=[a-z0-9][a-z0-9_.-]{{0,63}}"
    rf"|learning/graph(?:\?{_PROFILE})?"
    rf"|cron/jobs(?:\?{_PROFILE})?"
    r"|profiles"
    rf"|analytics/usage\?{_PROFILE}&days=(?:7|30|90)"
    rf"|plugins/gtmworks/routine-week\?{_PROFILE}&since=\d{{1,11}}"
    rf"|plugins/gtmworks/usage-(?:sessions\?{_PROFILE}&days=(?:7|30|90)|outcomes\?{_PROFILE})"
    rf"|plugins/gtmworks/(?:subscription-accounts|account-states)\?{_PROFILE}"
    rf"|env/reveal\?{_PROFILE}&key=(?:{'|'.join(REVEALED)})"
    r")$"
)

Call = Callable[[str], Awaitable[tuple[int, object]]]
# A profile's .env as the Engine's own `load_env` reads it under the profile's scope (dashboard/plugin_api.py).
EnvOf = Callable[[str], Awaitable[dict]]

class _Route:
    """One route asked: `open` while it holds a place, `late` once it gave it back, `left` once its time was over."""

    __slots__ = ("path", "kind", "state", "since")

    def __init__(self, path: str) -> None:
        self.path = path
        self.kind = path.split("?")[0]
        self.state = "waiting"
        self.since = 0.0


class _Turns:
    """At most `limit` routes at work at once across every batch, the waiting batches served in rotation: each place that
    frees goes to the next batch in turn that has a route it may start, which then goes to the back of the rotation."""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.routes: "dict[str, set[_Route]]" = {"open": set(), "late": set(), "left": set()}
        # Each waiting batch's routes in the order asked, and the batches in the order of their turn.
        self.waiting: "dict[object, list[tuple[_Route, asyncio.Future]]]" = {}
        self.rotation: "deque[object]" = deque()

    def _of(self, state: str, kind: str) -> int:
        return sum(route.kind == kind for route in self.routes[state])

    def _move(self, route: _Route, state: "str | None") -> None:
        if route.state in self.routes:
            self.routes[route.state].discard(route)
        route.state = state or "ended"
        if state:
            self.routes[state].add(route)
        self._fill()

    async def take(self, batch: object, route: _Route) -> None:
        place = asyncio.get_running_loop().create_future()
        if batch not in self.waiting:
            self.waiting[batch] = []
            self.rotation.append(batch)
        self.waiting[batch].append((route, place))
        self._fill()
        try:
            await place
        except asyncio.CancelledError:
            if place.done() and not place.cancelled():
                self.ended(route)  # handed a place as it was cancelled: pass it on
            else:
                self._forget(batch, place)
            raise

    def _forget(self, batch: object, place: asyncio.Future) -> None:
        left = [one for one in self.waiting.get(batch, []) if one[1] is not place]
        if left:
            self.waiting[batch] = left
        elif batch in self.waiting:
            del self.waiting[batch]
            self.rotation.remove(batch)

    def _may_start(self, route: _Route) -> bool:
        late = self._of("late", route.kind)
        return not late or late + self._of("open", route.kind) < SAME

    def _next(self) -> "tuple[object, int] | None":
        """The next batch in turn with a route it may start, and which: one of the LAST kinds only when no batch has another."""
        for last in (False, True):
            for batch in self.rotation:
                for at, (route, _) in enumerate(self.waiting[batch]):
                    if (route.kind in LAST) == last and self._may_start(route):
                        return batch, at
        return None

    def _fill(self) -> None:
        """Gives each free place to the next batch in turn that has a route it may start."""
        while len(self.routes["open"]) < self.limit:
            found = self._next()
            if found is None:
                return
            batch, at = found
            queue = self.waiting[batch]
            route, place = queue.pop(at)
            self.rotation.remove(batch)
            if queue:
                self.rotation.append(batch)
            else:
                del self.waiting[batch]
            if not place.done():
                route.state = "open"
                route.since = asyncio.get_running_loop().time()
                self.routes["open"].add(route)
                place.set_result(None)

    def overdue(self, route: _Route) -> None:
        """It has run past PATIENCE: it gives its place back, unless LATE already have."""
        if route.state == "open" and len(self.routes["late"]) < LATE:
            self._move(route, "late")

    def time_over(self, route: _Route) -> None:
        """Its time is over and it still runs: it no longer counts, unless as many of its kind as may have been left so."""
        if route.state in ("open", "late") and self._of("left", route.kind) < LEFT.get(route.kind, LEFT_OTHER):
            self._move(route, "left")

    def ended(self, route: _Route) -> None:
        self._move(route, None)

    def held(self, path: str) -> bool:
        """An earlier ask of this very path still runs past its time: asking it again would only hold one more thread."""
        now = asyncio.get_running_loop().time()
        return any(route.path == path and now - route.since < HELD for route in self.routes["left"])


# One gate for every batch asked in this process's event loop: made when first used, inside the running loop.
_gates: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, _Turns]" = weakref.WeakKeyDictionary()


def _gate(limit: int) -> _Turns:
    loop = asyncio.get_running_loop()
    held = _gates.get(loop)
    if held is None or held.limit != limit:
        held = _Turns(limit)
        _gates[loop] = held
    return held


def check(paths) -> list[str]:
    """The paths to ask, each once and in the order given, or ValueError when one is not a read route of the list."""
    if not isinstance(paths, list) or not paths or len(paths) > MAX:
        raise ValueError(f"name 1 to {MAX} paths")
    seen: dict[str, None] = {}
    for path in paths:
        if not isinstance(path, str) or len(path) > 200 or not ALLOWED.fullmatch(path):
            raise ValueError("not a path this route answers")
        seen.setdefault(path)
    return list(seen)


async def stream(paths, call: Call, *, limit: int = LIMIT, seconds: float = SECONDS, patience: float = PATIENCE,
                 ready: "Callable[[str], tuple[int, object] | None] | None" = None) -> AsyncIterator[dict]:
    """Every path answered as {path, status, body}, each as soon as it is, in the order they land. A route that fails or runs
    out of time is a 502 or a 504 for its own path alone. A caller that stops listening ends the routes still waiting. A path
    `ready` has the answer of is given at once and holds no place: only work takes a turn."""
    asked = check(paths)
    turns = _gate(limit)
    batch = object()
    loop = asyncio.get_running_loop()

    async def one(path: str) -> dict:
        given = ready(path) if ready else None
        if given:
            return {"path": path, "status": given[0], "body": given[1]}
        if turns.held(path):
            return {"path": path, "status": 504, "body": None}
        route = _Route(path)
        await turns.take(batch, route)
        # Never cancelled: a cancelled call leaves its thread running, and only its own end says the thread is free.
        running = asyncio.ensure_future(call(path))
        running.add_done_callback(lambda _: turns.ended(route))
        over = loop.time() + seconds
        try:
            while not running.done():
                left = over - loop.time()
                if left <= 0:
                    turns.time_over(route)
                    running.add_done_callback(_seen)
                    return {"path": path, "status": 504, "body": None}
                await asyncio.wait({running}, timeout=min(patience, left))
                if not running.done():
                    turns.overdue(route)
        except asyncio.CancelledError:
            running.add_done_callback(_seen)
            loop.call_later(max(0, over - loop.time()), turns.time_over, route)
            raise
        try:
            status, body = running.result()
        except Exception:  # noqa: BLE001 - one profile's failure is its own answer, never the batch's
            return {"path": path, "status": 502, "body": None}
        return {"path": path, "status": status, "body": body}

    tasks = [asyncio.ensure_future(one(path)) for path in asked]
    try:
        for landed in asyncio.as_completed(tasks):
            yield await landed
    finally:
        for task in tasks:
            task.cancel()


def _seen(running: asyncio.Future) -> None:
    """A route no one waits for any more ended: its failure is nobody's, and is not logged as one never read."""
    if not running.cancelled():
        running.exception()


async def read(paths, call: Call, **limits) -> list[dict]:
    """Every path's answer, as `stream` gives them, in the order asked."""
    landed = {answer["path"]: answer async for answer in stream(paths, call, **limits)}
    return [landed[path] for path in check(paths)]


def line(answer: dict) -> str:
    """One answer of `stream` as a line of JSON. Its body is the JSON text the Engine's own route wrote, passed on as it is: a
    table of variables is about 145 KB, and reading it only to write it again was this process's own work for each profile."""
    body = answer["body"]
    if body is None:
        body = "null"
    elif not isinstance(body, str):
        body = json.dumps(body)
    elif "\n" in body or "\r" in body:
        body = json.dumps(json.loads(body))
    return f'{{"path":{json.dumps(answer["path"])},"status":{int(answer["status"])},"body":{body}}}\n'


class Unchanged:
    """The answers of some routes, held while nothing they are made from was written since. `stamp` gives a profile's own mark
    for a route, its files' times and sizes, read before it, so a write during one is never missed; it answers None when there is
    none, and nothing is then held. An answer is held MINUTES at most, and only a good one is; the `most` last ones are.

    USAGE: the Engine counts a period's tools and Skills by reading every message of it again (a profile of 900 sessions took
    300 ms of the dashboard's one process), and most Agents of a Company are idle between two looks at Usage. Its mark is the
    profile's store; a period's start moves on, which MINUTES follows.

    SETTINGS: a profile's settings, its table of variables and what each of its tools can use, 6 to 47 ms each of that same
    process and worked out from its few settings files alone (settings_files.py), which change when a person or an Agent
    changes a setting: a Settings page asked over a hundred of them again at every open (#4510). A model list, a sign-in's
    state and a key's mark are not here: they change with the clock and with what a provider answers, not with a file.

    WEEK: what a profile's Routines did (routine_week.py), whose mark is the store, the jobs and their ledger. An answer `stands`
    refuses is not held: one that names a run still going changes with the clock.
    """

    USAGE = ("/api/analytics/usage", "/api/plugins/gtmworks/usage-sessions", "/api/plugins/gtmworks/usage-outcomes",
             "/api/plugins/gtmworks/routine-week")
    SETTINGS = ("/api/config", "/api/env", "/api/model/moa", "/api/tools/toolsets/image_gen/config",
                "/api/tools/toolsets/video_gen/config", "/api/tools/toolsets/web/config")
    MINUTES = 10

    def __init__(self, kinds: tuple, stamp: Callable[[str, str], object], now: Callable[[], float] = time.monotonic, most: int = 120,
                 stands: Callable[[str, object], bool] = lambda path, body: True) -> None:
        self.kinds = kinds
        self.stamp = stamp
        self.now = now
        self.most = most
        self.stands = stands
        self.held: "dict[str, tuple[object, float, tuple[int, object]]]" = {}

    def _profile(self, path: str) -> "str | None":
        asked = urlsplit(path)
        return parse_qs(asked.query).get("profile", [None])[0] if asked.path in self.kinds else None

    def _given(self, path: str, mark: object) -> "tuple[int, object] | None":
        had = self.held.pop(path, None)
        if had and mark is not None and had[0] == mark and self.now() - had[1] < self.MINUTES * 60:
            self.held[path] = had
            return had[2]
        return None

    def ready(self, path: str) -> "tuple[int, object] | None":
        """The answer held for this path, or None: for a mark cheap enough to take on the event loop."""
        profile = self._profile(path)
        try:
            return self._given(path, self.stamp(profile, urlsplit(path).path)) if profile and path in self.held else None
        except Exception:  # noqa: BLE001 - a profile the Engine does not hold: the route itself says so
            return None

    async def answer(self, path: str, call: Call) -> tuple[int, object]:
        profile = self._profile(path)
        if not profile:
            return await call(path)
        try:
            mark = await asyncio.to_thread(self.stamp, profile, urlsplit(path).path)
        except Exception:  # noqa: BLE001 - a profile the Engine does not hold: the route itself says so
            mark = None
        given = self._given(path, mark)
        if given:
            return given
        counted_at = self.now()
        status, body = await call(path)
        if mark is not None and status == 200 and self.stands(path, body):
            self.held[path] = (mark, counted_at, (status, body))
            while len(self.held) > self.most:
                del self.held[next(iter(self.held))]
        return status, body


async def reveal(path: str, env_of: EnvOf) -> tuple[int, object]:
    """A reveal path of the list answered as the Engine's reveal route answers it: the value, or the route's own 404 when
    the profile's .env holds no such variable. `path` has passed `check`, so it names a profile and one of REVEALED."""
    asked = parse_qs(urlsplit(path).query)
    profile, key = asked["profile"][0], asked["key"][0]
    if key not in REVEALED:
        raise ValueError("not a variable this route reveals")
    value = (await env_of(profile)).get(key)
    if value is None:
        return 404, {"detail": f"{key} not found in .env"}
    return 200, {"key": key, "value": value}
