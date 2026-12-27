"""The page open on an Agent's Screen, for Hermes's ``browser_vault`` (#5402, ADR 0098).

``browser_vault`` fills the page of Hermes's own browser tools, which no Agent has (ADR 0042). A plugin may name another
page (``register_browser_page_backend``, agent/browser_page_backend.py), and this is the one an Agent of gtmworks works on: the
browser of its Screen, in the Company's work sandbox.

The way there is the one the Engine has to the sandbox already, its ``ssh`` (terminal_backends/streams.py): RELAY runs in
the sandbox, reads the port the Screen's browser wrote down and joins this side to it. Nothing listens anywhere for it. What
is typed crosses that connection as a message and is on no command line. Hermes chooses the fields, checks the site and
writes the script (tools/browser_vault_tool.py); here it is only carried.

One operation holds one connection and one page: the page in front when it began. A person who takes control of the Screen
ends it: nothing is read or filled then.
"""
from __future__ import annotations

import contextlib
import json
import socket
import subprocess
import time
from contextvars import ContextVar

NAME = "screen"
# How long the browser has to answer one message. A page that shows a dialog of its own answers none.
ANSWER_SECONDS = 15.0
# In the sandbox: the port and the address the Screen's browser wrote down (sandbox/chromium names the folder), its address
# told first on a line of its own, then every byte carried both ways.
RELAY = ("import os,socket,sys,threading\n"
         "port,path=open(os.path.expanduser('~/.hermes/bot-desktop/browser-profile/DevToolsActivePort')).read().split()[:2]\n"
         "s=socket.create_connection(('127.0.0.1',int(port)),5)\n"
         "s.settimeout(None)\n"
         "os.write(1,(path+'\\n').encode())\n"
         "def up():\n"
         "  while d:=os.read(0,65536): s.sendall(d)\n"
         "  s.shutdown(socket.SHUT_WR)\n"
         "threading.Thread(target=up,daemon=True).start()\n"
         "while d:=s.recv(65536): os.write(1,d)\n")
FRONT = "JSON.stringify([document.visibilityState==='visible',document.hasFocus()])"


class NoPage(RuntimeError):
    """There is no page to work on, in words for the Agent."""


NO_BROWSER = ("No browser is open on your Screen. Open the site's sign-in page in the browser on your Screen first, then call "
              "this again.")
NO_FRONT = ("Your Screen's browser has no one page in front. Bring the site's sign-in page to the front, click on it, then "
            "call this again.")


class _Page:
    """One connection to the Screen's browser, on the page in front."""

    def __init__(self) -> None:
        self._relay = None
        self._socket = None
        self._last = 0
        try:
            self._connect()
            self._session = self._front()
        except BaseException:
            self.close()
            raise

    def _connect(self) -> None:
        from bots.desktop import placement, runtime
        from terminal_backends import streams
        from websockets.sync.client import unix_connect

        if placement.resolve().where != placement.TERMINAL or not runtime.published_env().get("DISPLAY"):
            raise NoPage(NO_BROWSER)
        env = placement.terminal_environment(create=False)
        command = env and streams.remote_command(env, ["python3", "-c", RELAY], interactive=True)
        if not command:
            raise NoPage(NO_BROWSER)
        ours, theirs = socket.socketpair()
        with theirs:
            self._relay = subprocess.Popen(command, stdin=theirs, stdout=theirs, stderr=subprocess.DEVNULL, close_fds=True)
        try:
            ours.settimeout(ANSWER_SECONDS)
            path = b""
            while not path.endswith(b"\n"):
                one = ours.recv(1)
                if not one or len(path) > 300:
                    raise NoPage(NO_BROWSER)
                path += one
            ours.settimeout(None)
            self._socket = unix_connect(uri=f"ws://127.0.0.1{path.decode().strip()}", sock=ours, compression=None,
                                        ping_interval=None, open_timeout=ANSWER_SECONDS, close_timeout=1, max_size=1 << 24)
        except BaseException:
            ours.close()
            raise

    def _ask(self, method: str, params: dict, session: str | None = None) -> dict:
        self._last += 1
        self._socket.send(json.dumps({"id": self._last, "method": method, "params": params,
                                      **({"sessionId": session} if session else {})}))
        until = time.monotonic() + ANSWER_SECONDS
        while True:
            answer = json.loads(self._socket.recv(timeout=max(0.0, until - time.monotonic())))
            if answer.get("id") == self._last:
                if "error" in answer:
                    raise RuntimeError("the browser refused the call")
                return answer["result"]

    def _run(self, session: str, expression: str):
        said = self._ask("Runtime.evaluate", {"expression": expression, "returnByValue": True, "awaitPromise": False}, session)
        if "exceptionDetails" in said:
            raise RuntimeError("the page's script failed")
        return said["result"].get("value")

    def _front(self) -> str:
        """The page a person would see: the one with the focus, else the only one that shows."""
        shown = []
        for target in self._ask("Target.getTargets", {})["targetInfos"]:
            if target.get("type") != "page":
                continue
            session = self._ask("Target.attachToTarget", {"targetId": target["targetId"], "flatten": True})["sessionId"]
            visible, focused = json.loads(self._run(session, FRONT))
            if focused:
                return session
            if visible:
                shown.append(session)
        if len(shown) != 1:
            raise NoPage(NO_FRONT)
        return shown[0]

    def run(self, expression: str):
        """The script's answer, and none when a person has control of the Screen, before it or by its end."""
        from bots.desktop import lease

        epoch = lease.assert_agent_may_act().epoch
        value = self._run(self._session, expression)
        if lease.get().epoch != epoch:
            raise lease.HumanHasControl("a person took control of the Screen")
        return value

    def close(self) -> None:
        for end in (self._socket and self._socket.close, self._relay and self._relay.kill, self._relay and self._relay.wait):
            if end:
                with contextlib.suppress(Exception):
                    end()


_open: ContextVar[_Page | None] = ContextVar("gtmworks_screen_page", default=None)


@contextlib.contextmanager
def held():
    """The page in front of the Agent's Screen, for as long as the operation inside lasts."""
    page = _Page()
    token = _open.set(page)
    try:
        yield page
    finally:
        _open.reset(token)
        page.close()


def backend():
    """What Hermes asks for the page: the one ``held`` holds, and none outside it."""
    from agent.browser_page_backend import BrowserPageBackend

    class ScreenPage(BrowserPageBackend):
        name = NAME

        def has_page(self, task_id: str) -> bool:
            return _open.get() is not None

        def evaluate(self, task_id: str, expression: str, *, secret: bool):
            return _open.get().run(expression)

    return ScreenPage()
