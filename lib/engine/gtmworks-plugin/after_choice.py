"""What a Routine may start after (#5424, #5426, ADR 0099): the one set of rules for the main Agent's tool (after_tool.py) and for a
Routine's settings on the screen, and the gateway's two routes the screen's choice comes by. gtmworks asks them with the
Engine's own key, after it checked that the person is an Administrator and that they agreed to who will read what is passed."""
from __future__ import annotations

import re

from . import after_store, look_store, routine_gate
from . import routine_after as after

ONE_A_DAY = re.compile(r"^\d{1,2} \d{1,2} \S+ \S+ \S+$")
# More than a Routine may start after, so one with too many is told so in words.
MOST_ASKED = 200


class Refused(Exception):
    """Nothing was changed; its words reach the Agent's reply, so never a path or a key. `why` names a rule for the screen,
    which says it in words of its own (lib/engine/routine-after.mjs)."""

    def __init__(self, said: str, why: str = ""):
        super().__init__(said)
        self.why = why


def may_wait(engine, profile: str, job: dict, called: str) -> None:
    schedule = job.get("schedule") if isinstance(job.get("schedule"), dict) else {}
    if engine.fed(profile, job) and schedule.get("kind") == "once":
        raise Refused(f"{called} is started by its webhook, so it cannot start after other Routines.", why="own_webhook")
    if schedule.get("kind") == "once" or after.is_over(job):
        raise Refused(f"{called} runs one time only. Only a Routine that comes back on its days can start after others.", why="schedule")
    if schedule.get("kind") != "cron" or not ONE_A_DAY.match(str(schedule.get("expr") or "")):
        raise Refused(f"{called} runs more than once a day or at an interval. Give it one time a day first: that becomes the latest time it starts at.", why="schedule")
    if job.get("script") == look_store.script_name(job["id"]):
        raise Refused(f"{called} runs only when something is new in an app. Turn that off in its settings first.", why="look")
    if job.get("monitor_url") or job.get("monitor_script"):
        raise Refused(f"{called} watches a page and runs only when it changes. Turn that off in its settings first.", why="page")
    if job.get("no_agent") or job.get("script") not in (None, "", after_store.script_name(job["id"])):
        raise Refused(f"{called} runs a script of its own, made on the Engine, so it cannot start after other Routines.", why="script")


def loop(engine, waiting: tuple[str, str], sources: list[dict]) -> list[dict] | None:
    """The Routines from a source back to the waiting one, when it would wait for itself."""
    paths, seen = [[one] for one in sources], set()
    while paths:
        path = paths.pop(0)
        here = (path[-1]["profile"], path[-1]["job"])
        if here == waiting:
            return path
        # What was kept for a Routine deleted since waits for nothing.
        if here in seen or engine.job(*here) is None:
            continue
        seen.add(here)
        with engine.within(here[0]):
            row = after_store.get(here[1])
        paths += [[*path, one] for one in (row["sources"] if row else [])]
    return None


def may_be_chosen(engine, profile: str, job: dict, called: str, sources: list[dict]) -> None:
    for one in sources:
        found = engine.job(one["profile"], one["job"])
        if found and engine.fed(one["profile"], found):
            raise Refused(f"{after.called(one['agent'], one['name'])} is started by a webhook, so what it answers may hold an outsider's words, and nothing can start after it.", why="webhook")
    if len(sources) > after.MOST_SOURCES:
        raise Refused(f"A Routine starts after {after.MOST_SOURCES} others at most, and these are {len(sources)}.", why="most")
    path = loop(engine, (profile, job["id"]), sources)
    if path:
        chain = ", which starts after ".join([called, *(after.called(one["agent"], one["name"]) for one in path)])
        raise Refused(f"That is a loop, and none of them would ever start: {chain}.", why="loop")


def _sources(engine, asked, held: list[dict]) -> list[dict]:
    """The Routines asked for, each by its profile and its job, with the names they have now. One that is gone stays only when
    it was chosen before, under the names kept then."""
    if not isinstance(asked, list) or not 0 < len(asked) <= MOST_ASKED:
        raise ValueError("after")
    sources = []
    for one in asked:
        its, ref = (one.get("profile"), one.get("job")) if isinstance(one, dict) else (None, None)
        if not isinstance(its, str) or not routine_gate.PROFILE.match(its) or not isinstance(ref, str) or not routine_gate.JOB.match(ref):
            raise ValueError("after")
        kept = next((row for row in held if (row["profile"], row["job"]) == (its, ref)), None)
        found = engine.job(its, ref)
        if found is None and kept is None:
            raise Refused("A Routine it would start after is gone.", why="gone")
        source = kept if found is None else {"profile": its, "job": ref, "agent": engine.shown(its) or (kept or {}).get("agent") or "",
                                             "name": " ".join(str(found.get("name") or ref).split())}
        if source not in sources:
            sources.append(source)
    return sources


def answer(body, act: str, engine) -> dict:
    """One route's answer; ValueError when the request is not one it answers. `on` sets the choice, or with `check` only says
    whether it can be set; `off` takes it off."""
    profile, ref = (body.get("profile"), body.get("job")) if isinstance(body, dict) else (None, None)
    if not isinstance(profile, str) or not routine_gate.PROFILE.match(profile) or not engine.home(profile).is_dir():
        raise ValueError("profile")
    if not isinstance(ref, str) or not routine_gate.JOB.match(ref):
        raise ValueError("job")
    job = engine.job(profile, ref)
    if job is None:
        return {"state": "missing"}
    here = after.After(engine, profile)
    if act == "off":
        with engine.within(profile):
            here.turn_off(ref)
        return {"state": "off"}
    try:
        with engine.within(profile):
            held = (after_store.get(ref) or {"sources": []})["sources"]
        sources = _sources(engine, body.get("after"), held)
        called = after.called(engine.shown(profile), str(job.get("name") or ref))
        may_wait(engine, profile, job, called)
        may_be_chosen(engine, profile, job, called, sources)
        if body.get("check") is not True:
            with engine.within(profile):
                here.turn_on(ref, sources)
    except Refused as refusal:
        return {"state": "refused", "why": refusal.why}
    except LookupError:
        return {"state": "missing"}
    return {"state": "on"}


def register(ctx) -> None:
    engine = after.Engine()

    # Hermes wires a plugin's factories once each by their qualified name, so this one's is its own (app_read.py `serve`).
    def wire_after_choice(app, adapter) -> None:
        from concurrent.futures import ThreadPoolExecutor

        workers = ThreadPoolExecutor(max_workers=1, thread_name_prefix="gtmworks-after-choice")

        def route(act: str):
            async def handle(request):
                refused = adapter._check_auth(request)
                if refused is not None:
                    return refused
                return await routine_gate.respond(request, workers, lambda body: answer(body, act, engine))
            return handle

        app.router.add_post("/gtmworks/routine-after/on", route("on"))
        app.router.add_post("/gtmworks/routine-after/off", route("off"))

    ctx.register_platform_handler("api_server", wire_after_choice)
