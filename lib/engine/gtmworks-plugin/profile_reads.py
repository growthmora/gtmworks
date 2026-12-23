"""One call that answers many of the Engine's own read routes at once (#2478).

A Settings part reads every Agent's profile: its settings, keys, model options, image backend, sign-ins or apps. The
Engine's dashboard answers each of those for one profile per request, so a Company of 19 Agents took about a hundred
calls, a few at a time, and a part waited 10 to 18 seconds. gtmworks asks this route instead, once per part, with the
list of the Engine's read routes it needs; each is answered inside the Engine, by the Engine's own route, with no
network between (the dashboard's application called in process), so every answer is the one the same request over HTTP
would have been, status and body. A part reads the Engine's answers exactly as it read the single ones.

Only the read routes in ALLOWED are answered, each as a plain GET with at most the query parameters named there (but for
the one reveal below): nothing that writes, no route of the plugin's own, and the routes' own answers hold only previews of
a secret. The one reveal a batch carries is a profile's key and address for a provider that lists its own models
(REVEALED, #2499): the Models page reads the list a key is served from the provider (lib/served-models.mjs), and asking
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

This module needs no web framework: `read` is given the function that makes one request (dashboard/plugin_api.py gives
it the dashboard's application), so it is tested alone."""
from __future__ import annotations

import asyncio
import re
import weakref
from collections import deque
from typing import Awaitable, Callable
from urllib.parse import parse_qs, urlsplit

# How many routes one call may name, and how many are asked of the Engine's own application at once.
MAX = 600
LIMIT = 2
# How long one route may take, from the moment it holds one of the LIMIT places, before its answer is a 504; the others are
# still answered. The web side gives the whole call 20 s (lib/engine/read-batch.mjs `deadline`), and a stalled route holds
# its place for all of SECONDS while the other places answer the rest, so SECONDS must be well under that: at most half
# (tests/plugin-profile-reads.test.mjs says so). Up to LIMIT stalled routes end together after SECONDS; beyond LIMIT the
# next ones wait a wave (2 x SECONDS), so only more than 2 x LIMIT stalled routes at once could outlast the web side, whose
# part then reads as it did before the batch. With the 20 s a route had before (#2521), the web side gave up first on one
# stalled route, dropped the healthy answers and marked the listener slow.
SECONDS = 8.0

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
    rf"|model/options(?:\?{_PROFILE})?"
    rf"|tools/toolsets/image_gen/config(?:\?{_PROFILE})?"
    rf"|providers/oauth(?:\?{_PROFILE})?"
    rf"|credentials/pool(?:\?{_PROFILE})?"
    rf"|mcp/catalog(?:\?{_PROFILE})?"
    rf"|skills(?:\?{_PROFILE})?"
    rf"|skills/content\?{_PROFILE}&name=[a-z0-9][a-z0-9_.-]{{0,63}}"
    rf"|learning/graph(?:\?{_PROFILE})?"
    rf"|cron/jobs(?:\?{_PROFILE})?"
    r"|profiles"
    rf"|plugins/gtmworks/subscription-accounts\?{_PROFILE}"
    rf"|env/reveal\?{_PROFILE}&key=(?:{'|'.join(REVEALED)})"
    r")$"
)

Call = Callable[[str], Awaitable[tuple[int, object]]]
# A profile's .env as the Engine's own `load_env` reads it under the profile's scope (dashboard/plugin_api.py).
EnvOf = Callable[[str], Awaitable[dict]]

class _Turns:
    """At most `limit` routes asked at once across every batch, the waiting batches served in rotation: each place that
    frees goes to the next batch in turn that has a route waiting, which then goes to the back of the rotation."""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.open = 0
        # Each waiting batch's routes in the order asked, and the batches in the order of their turn.
        self.waiting: "dict[object, deque[asyncio.Future]]" = {}
        self.rotation: "deque[object]" = deque()

    async def take(self, batch: object) -> None:
        if self.open < self.limit and not self.rotation:
            self.open += 1
            return
        place = asyncio.get_running_loop().create_future()
        if batch not in self.waiting:
            self.waiting[batch] = deque()
            self.rotation.append(batch)
        self.waiting[batch].append(place)
        try:
            await place
        except asyncio.CancelledError:
            if place.done() and not place.cancelled():
                self.give()  # handed a place as it was cancelled: pass it on
            else:
                self._forget(batch, place)
            raise

    def _forget(self, batch: object, place: asyncio.Future) -> None:
        queue = self.waiting.get(batch)
        if queue is None:
            return
        try:
            queue.remove(place)
        except ValueError:
            pass
        if not queue:
            del self.waiting[batch]
            self.rotation.remove(batch)

    def give(self) -> None:
        """A place freed: to the next batch in turn, or left open."""
        while self.rotation:
            batch = self.rotation.popleft()
            queue = self.waiting[batch]
            place = queue.popleft()
            if queue:
                self.rotation.append(batch)
            else:
                del self.waiting[batch]
            if not place.done():
                place.set_result(None)
                return
        self.open -= 1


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


async def read(paths, call: Call, *, limit: int = LIMIT, seconds: float = SECONDS) -> list[dict]:
    """Every path answered as {path, status, body}, in the order asked. A route that fails or runs out of time is a 502
    or a 504 for its own path alone."""
    asked = check(paths)
    turns = _gate(limit)
    batch = object()

    async def one(path: str) -> dict:
        await turns.take(batch)
        try:
            status, body = await asyncio.wait_for(call(path), timeout=seconds)
        except asyncio.TimeoutError:
            return {"path": path, "status": 504, "body": None}
        except Exception:  # noqa: BLE001 - one profile's failure is its own answer, never the batch's
            return {"path": path, "status": 502, "body": None}
        finally:
            turns.give()
        return {"path": path, "status": status, "body": body}

    return list(await asyncio.gather(*(one(path) for path in asked)))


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
