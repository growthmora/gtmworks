"""The Team chat's watch (#2081, ADR 0041 items 4 and 8): one route of the plugin that attaches to an Agent's Bot Chat as
the Engine's own viewer and carries the session's frames to gtmworks's server.

The Engine publishes every Step of a Bot Chat turn on the session's event stream, which only a client attached to the
gateway is sent (docs/engine-probes/team-chat-viewer.md). The gateway's socket is on loopback inside the Engine's
container, so the way in is this route, which attaches with the Engine's own client (`hermes_cli.gateway_client`,
`connect_gateway`, as Hermes's own dashboard does for a session edit) and relays. Hermes's code and image are not changed.

What a caller can ask of it is named here, and nothing else passes:

- the chat is the one the Engine names as the profile's canonical Bot Chat (`profiles.list`); the caller names a profile,
  never a session, and a profile the Engine does not hold, or one with no Bot Chat, is refused before any attach;
- the attach is made by the route itself (`session.resume`, then, for a turn already running, `session.events.since` from
  its first frame, so a viewer that joins mid-turn is sent what came before as well as what follows);
- the frames sent are the chat's own events, each as `{"method":"event","params":{...}}`, the first of them
  `watch.attached` with the session's state and id, then a `watch.beat` every BEAT seconds so a quiet turn keeps the connection;
- a call from the caller is `{"id", "method", "params"}` and is answered `{"id","result"}` or `{"id","error"}`; only a
  method in METHODS is run: `interrupt` (#2082), which stops the turn the caller names by its execution generation and
  pauses the chat's goal and loop with it, `control` (#5069, ADR 0097), which reads the chat's goal and loop, or runs one of
  the six actions in ACTIONS on them, and `clarify` and `approve` (#2083), which answer a question and a Permission request the turn waits on, by the prompt's id
  and its execution generation, with the session's own reply methods (`clarify.respond`, `approval.respond`), `command`
  (#4476, ADR 0090), which runs one command or Skill by its name and its words (`command.dispatch`), and `subagents` and
  `stop_subagent` (#5412), which list the sub-agents working on the chat and stop one. Any other method is
  refused with `method_not_named`, whatever it is. A method's params are the ones its function reads, a session id the caller
  sends is never used, and the chat's session is always the route's own.

This module needs no web framework or Engine module: `watch` is given the socket, the profile's chat lookup and the
gateway's connection, so it is tested alone (tests/plugin-team-watch.test.mjs)."""
from __future__ import annotations

import asyncio
import json
import re
import uuid
from typing import Any, Awaitable, Callable, Optional

# A profile's id as the Engine keeps it (the same as the plugin's other routes read).
PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
# Seconds between beats while nothing else is sent: the install's gateway ends a read silent for 60 s (lib/live-beat.mjs).
BEAT = 20.0
# What one frame may weigh: a larger one is dropped, not sent (a tool's whole answer can be megabytes).
FRAME_LIMIT = 1024 * 1024
REFUSED = 4004


class Refused(Exception):
    """The route does not attach: `reason` is a bounded word the caller reads, never the Engine's own text."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


# What a caller may do to the chat's goal and loop (#5069): the Engine's own words for each. Its other ones (editing a goal's
# words, its criteria, a heartbeat) are not here, so they are refused.
ACTIONS = frozenset({"goal.pause", "goal.resume", "goal.clear", "loop.pause", "loop.resume", "loop.stop"})
# Seconds the Engine has to pause what stands before a Stop, and again after it: the turn's own end never waits longer for it.
STANDING_WAIT = 2.0


async def pause(client: Any, session: str, kinds: tuple[str, ...]) -> None:
    """Pause those of the chat's `loop` and `goal` named in `kinds` that would begin another turn. One the Engine does not pause
    in time is not told: the Stop it belongs to has its own answer, and the shelf shows the goal or the loop as it stands."""
    async def paused() -> None:
        answer = await client.rpc("session.control.read", session_id=session)
        held = answer.get("control") if isinstance(answer, dict) else None
        for kind in kinds:
            state = held.get(kind) if isinstance(held, dict) else None
            if isinstance(state, dict) and state.get("status") == "active":
                await client.rpc("session.control", session_id=session, action=f"{kind}.pause")

    try:
        await asyncio.wait_for(paused(), STANDING_WAIT)
    except Exception:  # noqa: BLE001 - see above
        return


async def interrupt(client: Any, session: str, params: dict) -> dict:
    """Stop the turn running in the chat (#2082, ADR 0041 item 5): the Engine's `session.interrupt` with the turn's execution
    generation, which the Engine checks against the turn it runs (`stale_generation` for a turn that already ended). The
    session is the route's own chat and never the caller's. Answers the Engine's own answer.

    No turn of a goal or a loop begins behind a Stop (#5069). The Engine pauses the goal of a turn a person stops when it is
    told so (`hold_queue` said, false: nothing waiting is held back), and never a loop, whose next run may already wait behind
    the turn: so the loop is paused first. A turn that ended by itself just before leaves its goal to be paused here, also when
    another turn runs by now: the person asked for the chat to stop, and what stands is set going again from the shelf."""
    generation = params.get("execution_generation")
    if not isinstance(generation, int) or isinstance(generation, bool) or generation < 0:
        raise Refused("generation")
    await pause(client, session, ("loop",))
    try:
        answer = await client.rpc("session.interrupt", session_id=session, execution_generation=generation, hold_queue=False)
    finally:
        await pause(client, session, ("loop", "goal"))
    return answer if isinstance(answer, dict) else {}


async def went_on(client: Any, session: str, sent: Any, token: Any, *, attached: bool = True) -> bool:
    """Send the message a goal's resume answered with, on a connection attached to the chat; whether there was one. The Engine
    leaves the sending to the client that asked, as its Desktop does: nothing would begin otherwise. Hidden, so no client draws
    it as a person's; its token lets the Engine drop it if the goal is paused or cleared meanwhile. A connection not `attached` to
    the chat attaches first. A goal whose message did not go is paused again, never left running with nothing to run it."""
    if not isinstance(token, str) or not isinstance(sent, dict) or sent.get("type") != "send" or not isinstance(sent.get("message"), str):
        return False
    try:
        if not attached:
            await client.rpc("session.resume", session_id=session, omit_messages=True)
        await client.rpc("prompt.submit", session_id=session, text=sent["message"], input_id=f"gtmworks-goal-{uuid.uuid4().hex}",
                         display_kind="hidden", goal_resume=token)
    except Exception:
        await pause(client, session, ("goal",))
        raise
    return True


async def control(client: Any, session: str, params: dict) -> dict:
    """The chat's goal and loop as the Engine holds them (`session.control.read`), or one of ACTIONS on them (`session.control`)
    and what they are after it (#5069, ADR 0097). Who may do which is gtmworks's to check before it asks. A caller that names a
    session, a method or an action not in ACTIONS is refused, before the Engine is asked. `created_at` says which goal or loop the
    action is for, as the read gave it: one that another took the place of is `replaced`, and nothing is done to the other."""
    seen = params.get("created_at")
    if set(params) - {"action", "created_at"} or ("created_at" in params and
                                                  ("action" not in params or isinstance(seen, bool) or not isinstance(seen, (int, float)))):
        raise Refused("params")
    if "action" not in params:
        answer = await client.rpc("session.control.read", session_id=session)
        return {"control": answer.get("control") if isinstance(answer, dict) else None}
    action = params["action"]
    if not isinstance(action, str) or action not in ACTIONS:
        raise Refused("action")
    if seen is not None:
        now = await client.rpc("session.control.read", session_id=session)
        stands = (now.get("control") or {}).get(action.split(".")[0]) if isinstance(now, dict) else None
        if not isinstance(stands, dict) or stands.get("created_at") != seen:
            raise Refused("replaced")
    answer = await client.rpc("session.control", session_id=session, action=action)
    answer = answer if isinstance(answer, dict) else {}
    await went_on(client, session, answer.get("dispatch"), answer.get("goal_resume"))
    return {"control": answer.get("control")}


# A sub-agent's id as the Engine makes it (lib/turn-cards.mjs holds gtmworks's own to the same).
SUBAGENT = re.compile(r"^[A-Za-z0-9_.:-]{1,120}$")
# What gtmworks is told of one working sub-agent: the rest of the Engine's row stays in the Engine.
SUBAGENT_FIELDS = ("subagent_id", "goal", "started_at", "tool_count", "last_tool")


async def subagents(client: Any, session: str, params: dict) -> dict:
    """The sub-agents working on the chat (#5412): the Engine's `subagent.list`, which names them also to a viewer that
    attached after they started, and after their Turn ended."""
    if params:
        raise Refused("params")
    answer = await client.rpc("subagent.list", session_id=session)
    rows = answer.get("subagents") if isinstance(answer, dict) else None
    return {"subagents": [{key: row.get(key) for key in SUBAGENT_FIELDS} for row in rows or [] if isinstance(row, dict)]}


async def stop_subagent(client: Any, session: str, params: dict) -> dict:
    """Stop one working sub-agent of the chat (#5412): the Engine's `subagent.interrupt`, which stops that child alone and
    answers `found: false` for one that had ended or is not this chat's. Who may is gtmworks's to check before it asks."""
    subagent = params.get("subagent_id")
    if set(params) - {"subagent_id"} or not isinstance(subagent, str) or not SUBAGENT.match(subagent):
        raise Refused("subagent")
    reply = await client.rpc("subagent.interrupt", session_id=session, subagent_id=subagent)
    return {"found": isinstance(reply, dict) and reply.get("found") is True}


# The Engine's own id of a prompt, and the choices a Team chat answers a Permission request with: the Engine's own
# (gateway/session_controls.py) less `always`, a standing rule no shared chat sets (#2083), refused here too so no caller of
# the route sets one.
PROMPT = re.compile(r"^[A-Za-z0-9_@-]{1,120}$")
CHOICES = ("once", "session", "deny")
# The longest answer a question takes from here: the 20,000 characters a person may type into a question's card, as gtmworks
# sends them, several picks or a part that takes several as one JSON list (its brackets, quotes and escapes, at most six
# characters for each one typed).
ANSWER_LIMIT = 6 * 20000 + 8


def prompt_of(params: dict) -> tuple[str, int]:
    """The prompt a caller answers: its id and the execution generation of the turn that asked it, which the Engine checks
    against the turn waiting (`stale_generation` otherwise)."""
    prompt = params.get("prompt_id")
    generation = params.get("execution_generation")
    if not isinstance(prompt, str) or not PROMPT.match(prompt):
        raise Refused("prompt")
    if not isinstance(generation, int) or isinstance(generation, bool) or generation < 0:
        raise Refused("generation")
    return prompt, generation


async def clarify(client: Any, session: str, params: dict) -> dict:
    """Answer the question the turn waits on (#2083, ADR 0041 item 6): the Engine's `clarify.respond` with the prompt's id, its
    turn's generation and the answer's words. The first answer settles it; the Engine's answer says whether this one did
    (`status: resolved`). The session is the route's own chat and never the caller's."""
    prompt, generation = prompt_of(params)
    answer = params.get("answer")
    if not isinstance(answer, str) or len(answer) > ANSWER_LIMIT:
        raise Refused("answer")
    reply = await client.rpc("clarify.respond", session_id=session, prompt_id=prompt, execution_generation=generation, answer=answer)
    return reply if isinstance(reply, dict) else {}


async def approve(client: Any, session: str, params: dict) -> dict:
    """Answer the Permission request the turn waits on (#2083, ADR 0041 item 6): the Engine's `approval.respond` with the
    prompt's id, its turn's generation and one of the Engine's own choices. The session is the route's own chat."""
    prompt, generation = prompt_of(params)
    choice = params.get("choice")
    if choice not in CHOICES:
        raise Refused("choice")
    reply = await client.rpc("approval.respond", session_id=session, prompt_id=prompt, execution_generation=generation, choice=choice)
    return reply if isinstance(reply, dict) else {}


async def connection(client: Any, session: str, params: dict) -> dict:
    """Close the connection box the turn waits on (#4561): the Engine's `connection.respond` with Continue, by the card's own id.
    It can only close it: an App is connected by the press, checked in gtmworks, and seen here by the plugin (app_box.py)."""
    op = params.get("op_id")
    if not isinstance(op, str) or not PROMPT.match(op):
        raise Refused("prompt")
    reply = await client.rpc("connection.respond", owner={"type": "session", "session_id": session}, op_id=op,
                             result={"settled_by": "continue"})
    return reply if isinstance(reply, dict) else {}


# The Engine's own requests for a sign-in or a one-time code (#5402, gateway/session_vault_prompt.py), sent to whoever watches the
# chat and answered by the request's own id. Its other requests (a sudo, an API key) are no caller's here.
SIGN_IN = ("vault.save_login", "vault.code")
REQUEST = re.compile(r"^srq-[0-9a-f]{12}$")
# The longest thing a person gives: a name and a password as one JSON object.
VALUE_LIMIT = 20000


def sign_in_asked(request: Any) -> Optional[dict]:
    """A request of the Engine as a prompt the caller draws a box for, None for any other."""
    if not isinstance(request, dict) or request.get("method") not in SIGN_IN or not isinstance(request.get("params"), dict):
        return None
    asked = {key: value for key, value in request["params"].items() if key in ("site", "origin")}
    return {"kind": "sign_in", "prompt_id": request.get("id"), "method": request["method"], "params": asked}


async def sign_in(client: Any, _session: str, params: dict) -> dict:
    """What a person typed in the box, or nothing for "Not now", handed to the Engine as its request's answer. The Engine takes one
    only for a chat this connection is attached to, answers nothing to it, and tells every watcher that the box closed. The value
    goes from this frame to that one alone: it is in no answer, no error and no log."""
    request, value = params.get("request_id"), params.get("value")
    if not isinstance(request, str) or not REQUEST.match(request):
        raise Refused("prompt")
    if not isinstance(value, str) or len(value) > VALUE_LIMIT:
        raise Refused("answer")
    await client.websocket.send(json.dumps({"jsonrpc": "2.0", "id": request, "result": {"value": value}}))
    return {"sent": True}


# A command's or a Skill's name, without its slash, and the longest words after it: the 20,000 characters one message carries
# (lib/message-length.mjs).
NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}")
ARG_LIMIT = 20000
# Seconds the Engine has to answer a command: some read a store or start a worker, and none is a turn of the Agent's.
COMMAND_WAIT = 40.0


async def command(connect: Callable[[], Any], session: str, params: dict) -> dict:
    """Run one command or Skill on the route's own chat (#4476, ADR 0090): the Engine's `command.dispatch`, which runs a Skill,
    a plugin's command and a built-in alike. Which of them a person may run is gtmworks's to check before it asks
    (lib/engine-commands.mjs). A caller that names anything but the command and its words, a session or a method above all, is
    refused, before the Engine is asked. It opens a connection of its own (`APART`). Answers the Engine's directive: a message to send, which gtmworks sends as the person's own, or words to show."""
    if set(params) - {"name", "arg"}:
        raise Refused("params")
    name = params.get("name")
    arg = params.get("arg", "")
    if not isinstance(name, str) or not NAME.fullmatch(name):
        raise Refused("name")
    if not isinstance(arg, str) or len(arg) > ARG_LIMIT:
        raise Refused("arg")
    async with connect() as client:
        answer = await client.rpc("command.dispatch", session_id=session, name=name, arg=arg, _timeout=COMMAND_WAIT)
        # A goal resumed by its command (`/goal resume`, #5069) goes on as the shelf's Resume does: its message is the Engine's
        # own instructions, never one to send as a person's.
        if isinstance(answer, dict) and answer.get("goal_resume"):
            if await went_on(client, session, answer, answer["goal_resume"], attached=False):
                return {"type": "exec", "output": answer.get("notice") or ""}
    return answer if isinstance(answer, dict) else {}


# The methods a caller may call, each the name the caller uses mapped to the function that runs it.
METHODS: dict[str, Callable[..., Awaitable[Any]]] = {"interrupt": interrupt, "control": control, "clarify": clarify,
                                                      "approve": approve, "connection": connection, "sign_in": sign_in,
                                                      "command": command, "subagents": subagents,
                                                      "stop_subagent": stop_subagent}
# The methods run beside the others, each given the way to a connection of its own in place of the watch's: a command may take long, and a Stop or an answer never waits
# behind it. The Engine also keeps some of a command's work (`/cron add`) from a connection attached to a chat, and this one is not.
APART = frozenset({"command"})


def event(type_: str, payload: Optional[dict] = None, **more) -> str:
    return json.dumps({"method": "event", "params": {"type": type_, "payload": payload or {}, **more}})


def state(snapshot: dict) -> dict:
    """What a caller is told of the session as it attached: whether a turn runs, its generation and the stream's last
    sequence, the epoch of that stream (a new one once the Engine restarted, which numbers its turns afresh: what a caller asked
    of a turn before then says nothing of a turn now, #5807), and the prompts the turn waits on."""
    prompts = snapshot.get("prompts")
    return {"running": snapshot.get("running") is True,
            "execution_generation": snapshot.get("execution_generation"),
            "last_sequence": snapshot.get("last_sequence"),
            "replay_epoch": snapshot.get("replay_epoch"),
            "prompts": [*(prompts if isinstance(prompts, list) else []), *filter(None, map(sign_in_asked, snapshot.get("open_requests") or []))]}


async def attach(client: Any, session: str, send: Callable[[str], Awaitable[None]]) -> dict:
    """`session.resume` of the chat, its state sent, and a running turn's earlier frames sent after it. The frames before
    the attach are asked of the Engine's own stream from sequence 0; when the stream no longer holds them the state says
    `replayed: false` and the caller reads what follows only. The state names the chat's session (#3122), so who stopped or
    answered through this watch is kept against the session the Engine answered from."""
    snapshot = await client.rpc("session.resume", session_id=session, omit_messages=True)
    held = state(snapshot if isinstance(snapshot, dict) else {})
    replayed = False
    earlier: list = []
    if held["running"]:
        try:
            # The Engine answers `snapshot_required` to a read that does not name the stream's replay epoch, which the resume
            # reply carries (gateway/session_events.py `since`): the epoch of this attach, and from the stream's first frame.
            since = await client.rpc("session.events.since", session_id=session, last_sequence=0,
                                     replay_epoch=snapshot.get("replay_epoch") if isinstance(snapshot, dict) else None)
        except Exception:  # noqa: BLE001 - a turn read from here on is still watched
            since = None
        if isinstance(since, dict) and since.get("snapshot_required") is not True and isinstance(since.get("events"), list):
            # The Engine numbers a session's stream on across its turns, so the stream from 0 can hold the turns before this
            # one: only the running turn's own frames (its execution generation) are replayed, never an earlier turn's, which
            # the caller would read as a turn of its own.
            generation = held["execution_generation"]
            earlier = [one for one in since["events"] if isinstance(one, dict) and one.get("execution_generation") in (None, generation)]
            replayed = True
    await send(event("watch.attached", {**held, "replayed": replayed, "session": session}))
    for frame in earlier:
        await send(json.dumps({"method": "event", "params": frame}))
    return held


async def watch(socket: Any, profile: str, *, chat_of: Callable[[str], Awaitable[Optional[str]]],
                connect: Callable[[str], Any], beat: float = BEAT) -> None:
    """Watch `profile`'s Bot Chat over `socket` (accepted; `send_text`, `receive_text`, `close`) until either end closes.
    `chat_of(profile)` answers the profile's canonical Bot Chat session id, None when the Engine holds no such profile or
    the profile has no chat; `connect(profile)` is the Engine's `connect_gateway` for the profile, an async context
    manager of a client with `rpc` and `events`. Raises Refused before any attach."""
    if not isinstance(profile, str) or not PROFILE.match(profile):
        raise Refused("profile")
    session = await chat_of(profile)
    if not isinstance(session, str) or not session:
        raise Refused("no_chat")
    lock = asyncio.Lock()
    loop = asyncio.get_running_loop()
    last = loop.time()

    async def send(text: str) -> None:
        nonlocal last
        if len(text.encode("utf-8")) > FRAME_LIMIT:
            return
        async with lock:
            await socket.send_text(text)
            last = loop.time()

    async with connect(profile) as client:
        await attach(client, session, send)

        async def relay() -> None:
            # The chat's own events only: another session's frame, or the gateway's own, is not this chat's.
            while True:
                # The beat is due `beat` seconds after the last thing sent, not after the last frame read: a gateway busy with
                # other sessions would otherwise keep a quiet chat's connection silent past the install's read limit.
                try:
                    frame = await asyncio.wait_for(client.events.get(), timeout=max(0.01, beat - (loop.time() - last)))
                except asyncio.TimeoutError:
                    await send(event("watch.beat"))
                    continue
                if isinstance(frame, Exception):
                    raise frame
                params = frame.get("params") if isinstance(frame, dict) else None
                if isinstance(frame, dict) and frame.get("method") == "event" and isinstance(params, dict) and params.get("session_id") == session:
                    await send(json.dumps({"method": "event", "params": params}))
                elif isinstance(params, dict) and params.get("session_id") == session and sign_in_asked(frame):
                    await send(event("sign_in.request", sign_in_asked(frame)))

        async def calls() -> None:
            while True:
                raw = await socket.receive_text()
                try:
                    call = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(call, dict):
                    continue
                name = call.get("method")
                at = call.get("id")
                params = call.get("params")
                run = METHODS.get(name) if isinstance(name, str) else None
                if run is None:
                    await send(json.dumps({"id": at, "error": {"code": REFUSED, "message": "method_not_named"}}))
                elif name in APART:
                    task = asyncio.create_task(answered(at, run(lambda: connect(profile), session, params if isinstance(params, dict) else {})))
                    beside.add(task)
                    task.add_done_callback(left)
                else:
                    await answered(at, run(client, session, params if isinstance(params, dict) else {}))

        async def answered(at: Any, work: Awaitable[Any]) -> None:
            try:
                answer = json.dumps({"id": at, "result": await work}, ensure_ascii=False)
                if len(answer.encode("utf-8")) > FRAME_LIMIT:
                    raise Refused("too_long")
            except Refused as error:
                answer = json.dumps({"id": at, "error": {"code": REFUSED, "message": error.reason}})
            except Exception as error:  # noqa: BLE001 - the Engine's refusal is told by its bounded code, never its text
                code = getattr(error, "code", None)
                answer = json.dumps({"id": at, "error": {"code": code if isinstance(code, int) else 5000, "message": str(error)[:80]}})
            await send(answer)

        beside: set[asyncio.Task] = set()

        def left(task: asyncio.Task) -> None:
            # One that could not be sent (the page went) is read here, so it is not logged as an error nobody read.
            beside.discard(task)
            if not task.cancelled():
                task.exception()

        tasks = [asyncio.create_task(relay()), asyncio.create_task(calls())]
        try:
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        finally:
            ending = [*tasks, *beside]
            for task in ending:
                task.cancel()
            await asyncio.gather(*ending, return_exceptions=True)
