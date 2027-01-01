"""What a Pause ends and holds beside Hermes's own stop (#5938, ADR 0105): what runs already, one Agent's Tasks, and the goals, the
loops and the heartbeats of its chats. Hermes's file (pause.py) holds new work alone, its board's dispatcher reads that of the
Engine and not of a Task's Agent, and no chat's goal reads it (docs/engine-probes/agents-pause.md).

Each is ended or held with Hermes's own act for it, and only what no person started:

- a Routine's run is cancelled (``cron/jobs.py`` ``cancel_job_run``): ledger and schedule stay right, and it raises no alert. A run
  asked for by hand while the Pause stands goes on, as Hermes's own Run now does. One that was going already is ended whoever
  asked for it: Hermes does not keep who;
- a Task goes back to waiting (``kanban_db.reclaim_task``), with no failure counted, and its own record says why (`CUT`);
- a goal, a loop and a heartbeat are paused as their own Pause does, and the Turn one of them runs is interrupted. What was paused here is set going again
  after the lift, and what a person paused stays so. A person's own Turn is never touched;
- the Run of an outside event is interrupted.

Two watches look every few seconds while something is held: the gateway's, which runs the Routines, the Tasks and the events, and
the management listener's, where the private Conversations run and from which a Team chat is reached (team_watch.py)."""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import threading
import time
from pathlib import Path

from . import pause

logger = logging.getLogger(__name__)

WATCH_SECONDS = 3.0
# What Hermes keeps of why: on the cut Task's own record, a cancelled run's and a held goal's. gtmworks reads the Task's (lib/engine/board.mjs).
CUT = "gtmworks: paused"
# How a Turn that a goal or a loop started begins (hermes_cli/goals/manager.py, hermes_cli/loops.py).
OWN = ("[Continuing toward your standing goal", "[/loop wakeup #")
KINDS = ("goal", "loop", "heartbeat")
# How long a chat is looked at again after its goal was paused, for a Turn that was just beginning.
AGAIN_SECONDS = 30.0
LATE_EVENT_SECONDS = 60.0


def root() -> Path:
    from hermes_cli.profiles import get_profile_dir
    return Path(get_profile_dir("probe")).parent


@contextlib.contextmanager
def within(home: Path):
    from hermes_cli.web_server_cron import _cron_store_scope
    with _cron_store_scope(home) as jobs:
        yield jobs


def held(profiles: Path) -> dict[str, dict]:
    """Every profile of the Engine a Pause of ours holds, its file made to follow what stands."""
    found = {}
    for home in sorted(one for one in profiles.glob("co-*") if pause.MAIN.match(one.name)):
        try:
            if (home / "plugin-data" / "gtmworks" / "data.db").is_file():
                with within(home):
                    found.update(pause.settle(profiles, home.name))
        except Exception as error:  # noqa: BLE001 - the other Companies are looked at, and this one again in a moment
            logger.warning("gtmworks: what %s paused could not be read: %s", home.name, type(error).__name__)
    return found


def each(profiles: dict[str, dict], ends) -> None:
    for name, held_by in profiles.items():
        try:
            ends(name, held_by)
        except Exception as error:  # noqa: BLE001 - the others are ended, and this one is tried again in a moment
            logger.warning("gtmworks: the paused work of %s was not ended: %s", name, type(error).__name__)


# One Agent's Tasks.


def hold_tasks() -> None:
    """Hermes's dispatcher leaves a held Agent's Task where it waits, in every process that dispatches. Neither of its own two ways
    fits: a guard writes one line on the Task each minute, and an Agent it takes for missing writes that the Task has none."""
    from hermes_cli import kanban_db_dispatch as dispatch
    from hermes_cli.profiles import get_profile_dir
    lane = dispatch._dispatch_lane_task
    if getattr(lane, "gtmworks_pause", False):
        return

    def held_lane(conn, row, assignee, result, **kwargs):
        try:
            waits = pause.of(get_profile_dir(assignee)) is not None
        except Exception:  # noqa: BLE001 - a name Hermes does not know is its own to refuse
            waits = False
        if waits:
            # The list Hermes counts as waiting for a reason, so it warns of no stuck board.
            result.skipped_nonspawnable.append(row["id"])
            return False
        return lane(conn, row, assignee, result, **kwargs)

    held_lane.gtmworks_pause = True
    dispatch._dispatch_lane_task = held_lane


# The gateway's.


def _moment(stamp) -> float:
    from datetime import datetime
    try:
        return datetime.fromisoformat(str(stamp).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


def end_routines(home: Path, since: float) -> int:
    """Cancel each run of the profile's Routines but one asked for by hand after the Pause."""
    from cron.executions import live_executions
    from hermes_cli.webhook import _load_subscriptions
    ended = 0
    with within(home) as jobs:
        every = {str(job["id"]): job for job in jobs.list_jobs(include_disabled=True)}
        running = live_executions(list(every))
        fed = {str(route.get("cron_job")) for route in _load_subscriptions().values() if isinstance(route, dict)} if running else set()
        for job, run in running.items():
            # An event let in just before the press may reach its Routine just after it; no later one comes (lib/agent-events.mjs).
            if not run.get("scheduled_instant") and _moment(run.get("claimed_at") or run.get("started_at")) > since + (LATE_EVENT_SECONDS if {job, str(every[job].get("name"))} & fed else 0):
                continue
            jobs.cancel_job_run(job, CUT)
            ended += 1
    return ended


def end_tasks(profiles) -> int:
    """Put each Task a held Agent works on back to waiting, on every board."""
    from hermes_cli import kanban_db
    from hermes_cli.kanban_db_boards import list_boards
    from hermes_cli.kanban_db_connect import connect
    names, ended = list(profiles), 0
    for board in list_boards(include_archived=False) if names else ():
        conn = connect(board=board["slug"])
        try:
            rows = conn.execute(f"SELECT id FROM tasks WHERE status = 'running' AND assignee IN ({','.join('?' * len(names))})", names).fetchall()
            for row in rows:
                ended += bool(kanban_db.reclaim_task(conn, row["id"], reason=CUT))
        finally:
            conn.close()
    return ended


def end_events(runner, profile: str) -> int:
    """Interrupt each Run an outside event started."""
    from agent.interrupt_compat import request_hard_interrupt
    ended = 0
    for key, agent in list((getattr(runner, "_running_agents", None) or {}).items()):
        if str(key).startswith(f"agent:{profile}:webhook:") and hasattr(agent, "interrupt"):
            ended += bool(request_hard_interrupt(agent, CUT))
    return ended


def _keep_watch(look, name: str) -> threading.Thread:
    def watch() -> None:
        while True:
            time.sleep(WATCH_SECONDS)
            try:
                look()
            except Exception as error:  # noqa: BLE001 - looked at again in a moment
                logger.warning("gtmworks: paused work could not be looked at: %s", type(error).__name__)

    thread = threading.Thread(target=watch, daemon=True, name=name)
    thread.start()
    return thread


def _hold_tasks() -> None:
    try:
        hold_tasks()
    except Exception:  # noqa: BLE001 - the plugin is there without it: a paused Agent's Tasks are then ended as they start
        logger.warning("gtmworks: one Agent's Tasks cannot be held where they wait", exc_info=True)


def register(ctx) -> None:
    _hold_tasks()

    # Hermes wires a plugin's factories once each by their qualified name, so the gateway has one watch, whatever its profiles.
    def wire_pause(_app, _adapter) -> None:
        from gateway.run import _gateway_runner_ref

        def look() -> None:
            profiles = root()
            stands = held(profiles)
            each(stands, lambda name, by: end_routines(profiles / name, by["at"]))
            each(stands, lambda name, _by: end_events(_gateway_runner_ref(), name))
            end_tasks(stands)

        _keep_watch(look, "gtmworks-pause")

    ctx.register_platform_handler("api_server", wire_pause)


# The chats'.


def _kept():
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS pause_held (session TEXT NOT NULL, kind TEXT NOT NULL, at REAL NOT NULL, PRIMARY KEY (session, kind))")
    return db


def _manager(kind: str, session: str):
    if kind == "goal":
        from hermes_cli.goals import GoalManager as Manager
    elif kind == "loop":
        from hermes_cli.loops import LoopManager as Manager
    else:
        from hermes_cli.heartbeat import HeartbeatManager as Manager
    return Manager(session_id=session)


def _active() -> list[tuple[str, str]]:
    """Each goal, loop and heartbeat of the profile that would begin another Turn, as Hermes keeps them in the profile's own store."""
    from hermes_cli.goals.manager import _get_session_db
    db, found = _get_session_db(), []
    for kind in KINDS if db is not None else ():
        for entry in db.state_meta.list_prefix(f"{kind}:"):
            try:
                status = json.loads(entry.value).get("status")
            except (TypeError, ValueError, AttributeError):
                continue
            if status == "active":
                found.append((entry.key.partition(":")[2], kind))
    return found


class Chats:
    """The chats of the profiles a Pause holds, in the management listener's process. `connect` is its way to a profile's gateway
    (dashboard/plugin_api.py `_gateway`)."""

    def __init__(self, connect):
        self.connect = connect
        # The profiles whose chats this process may have held: each of them once, as it starts.
        self.before: set[str] | None = None

    def look(self) -> None:
        profiles = root()
        stands = held(profiles)
        each(stands, lambda name, _by: self.hold(profiles / name))
        before = {one.parents[2].name for one in profiles.glob("*/plugin-data/gtmworks/data.db")} if self.before is None else self.before
        self.before = set(stands)
        for name in before - set(stands):
            if (profiles / name).is_dir() and pause.of(profiles / name) is not None:
                # Its Company could not be read just now, and its file says it is held still.
                self.before.add(name)
            elif (profiles / name).is_dir():
                # Looked at again until nothing of it waits: a fault is tried again, and so is a goal whose chat nobody has open.
                self.before.add(name)
                each({name: {}}, lambda one, _by: self.go_on(profiles / one) or self.before.discard(one))

    def hold(self, home: Path) -> None:
        with within(home):
            db = _kept()
            try:
                for session, kind in _active():
                    with db:
                        db.execute("INSERT OR REPLACE INTO pause_held VALUES (?, ?, ?)", (session, kind, time.time()))
                    manager = _manager(kind, session)
                    manager.pause() if kind == "heartbeat" else manager.pause(reason=CUT)
                fresh = {row[0] for row in db.execute("SELECT session FROM pause_held WHERE at > ?", (time.time() - AGAIN_SECONDS,))}
            finally:
                db.close()
            for session in fresh:
                self._interrupt(home, session)

    def go_on(self, home: Path) -> bool:
        """What this module paused is set going again; a goal or a loop a person paused or ended since is theirs. True while a goal waits for its private
        Conversation to be opened: its next Turn needs a chat to run in."""
        waits = False
        with within(home):
            db = _kept()
            try:
                for session, kind in db.execute("SELECT session, kind FROM pause_held").fetchall():
                    state = _manager(kind, session).state
                    if state is not None and state.status == "paused" and (kind == "heartbeat" or state.paused_reason == CUT):
                        if kind != "goal":
                            _manager(kind, session).resume()
                        elif not self._resume_goal(home, session):
                            waits = True
                            continue
                    with db:
                        db.execute("DELETE FROM pause_held WHERE session = ? AND kind = ?", (session, kind))
            finally:
                db.close()
        return waits

    # A private Conversation runs in this process, and a Team chat in the gateway's.

    def _live(self, session: str):
        from tui_gateway import server
        return next(((sid, held_) for sid, held_ in list(server._sessions.items()) if str(held_.get("session_key") or "") == session), (None, None))

    def _team_chat(self, home: Path) -> str | None:
        from . import session_store, teamchat
        store = session_store.acquire(home)
        try:
            return teamchat.chat_in(store)
        finally:
            session_store.release(store)

    def _interrupt(self, home: Path, session: str) -> None:
        sid, live = self._live(session)
        if live is not None:
            turn = live.get("inflight_turn") or {}
            if live.get("running") and str(turn.get("user") or "").startswith(OWN):
                from agent.interrupt_compat import request_hard_interrupt
                # Only the Turn: what a person sent meanwhile waits behind it, and is answered.
                request_hard_interrupt(live.get("agent"), CUT)
            from tui_gateway.methods_session_control import _publish_session_control_snapshot
            _publish_session_control_snapshot(sid, live, only_if_changed=True)
        elif session == self._team_chat(home):
            asyncio.run(self._interrupt_team(home, session))

    async def _interrupt_team(self, home: Path, session: str) -> None:
        async with self.connect(home.name) as client:
            snapshot = await client.rpc("session.resume", session_id=session, omit_messages=True)
            for turn in (snapshot if isinstance(snapshot, dict) else {}).get("pending") or []:
                if turn.get("status") == "started" and str(turn.get("text") or "").startswith(OWN):
                    await client.rpc("session.interrupt", session_id=session, execution_generation=turn.get("execution_generation"), hold_queue=False)

    def _resume_goal(self, home: Path, session: str) -> bool:
        sid, live = self._live(session)
        if live is not None:
            from tui_gateway import server
            went = server._methods["session.control"]("gtmworks-pause", {"session_id": sid, "action": "goal.resume"}).get("result") or {}
            message = (went.get("dispatch") or {}).get("message")
            if message and went.get("goal_resume"):
                # Hidden, so no page draws it as a person's; its token lets Hermes drop it if the goal is paused or cleared meanwhile.
                server._methods["prompt.submit"]("gtmworks-pause", {"session_id": sid, "text": message, "display_kind": "hidden", "goal_resume": went["goal_resume"]})
            return True
        if session == self._team_chat(home):
            asyncio.run(self._resume_team(session, home))
            return True
        return False

    async def _resume_team(self, session: str, home: Path) -> None:
        from . import team_watch
        async with self.connect(home.name) as client:
            answer = await client.rpc("session.control", session_id=session, action="goal.resume")
            await team_watch.went_on(client, session, answer.get("dispatch"), answer.get("goal_resume"), attached=False)


def watch_chats(connect) -> threading.Thread:
    _hold_tasks()
    return _keep_watch(Chats(connect).look, "gtmworks-pause-chats")
