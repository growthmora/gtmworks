"""An Agent that finds the Company's one Screen taken is told so, and what to do until it is free.

A Company's Agents share one work sandbox, which has one display: one Agent's Screen is awake at a time (decision 0068).
Hermes knows of no such thing (tools/bot_desktop/sandbox_host.py, "one profile per sandbox"). It tried to start a second X
server, twice, for three quarters of a minute, and answered the Agent with the server's own error: "Server is already active for
display 20. If this server is no longer running, remove /tmp/.X20-lock and start again". An Agent cannot tell from that that
a colleague is at work, and one that did as it was told would have ended that work.

So the sandbox is asked first, when the Agent's own Screen is not up. Nothing is refused that would have worked.

Hermes puts a Screen to sleep once nobody has used it for a while (tools/bot_desktop/runtime.py `stop_if_idle`), and looks only
at the Screens of the profiles its dashboard was asked about since it started (tui_gateway/methods_display_watch.py). One left
up over a restart of the Engine stayed up, and every other Agent without one. So an Agent that needs it applies that same
rule to it first.
"""
from __future__ import annotations

import re
import time
from pathlib import Path

TOOL = "computer_use"
AGENT = re.compile(r"(?:ag|co)-[\w-]+$")
# The Screen of each Agent has a folder here (tools/bot_desktop/sandbox_host.py `_remote_dir`): one is up while its launcher
# runs and its server answers on the socket.
ASK = ('for s in /tmp/hermes-bot-desktop/*/; do [ -S "$s/rfb.sock" ] && kill -0 "$(cat "$s/launcher.pid")" 2>/dev/null '
       '&& basename "$s"; done')
MEANWHILE = ("Do not stop its programs or remove its lock: that would end the other Agent's work. Go on without the Screen "
             "where you can (web_extract, or `chromium --headless` in the terminal, reads a page or makes a picture of it), "
             "and otherwise tell your person that you are waiting for the Screen, and try again later.")


def _sandbox():
    """The sandbox's terminal, or None when a start would not meet another Agent's Screen: this one's own is up, or its Screen is
    not in the sandbox."""
    from tools.bot_desktop import placement, runtime

    if placement.resolve().where != placement.TERMINAL or runtime.published_env().get("DISPLAY"):
        return None
    return placement.terminal_environment()


def _minutes(home: Path) -> int | None:
    """Whole minutes since the Screen was last used, as Hermes stamps it for its own idle stop."""
    try:
        return max(0, int((time.time() - (home / "bot-desktop" / "activity").stat().st_mtime) // 60))
    except OSError:
        return None


def taken(tool: str, profile: str, home: Path) -> str | None:
    """What to answer in place of a start that cannot succeed, or None to let the call go on."""
    if tool != TOOL or (env := _sandbox()) is None:
        return None
    # A sandbox that is away answers with ssh's own words, which name nobody: the call goes on and says that.
    other = next((name for name in env.execute(ASK, timeout=15)["output"].split() if AGENT.match(name) and name != profile), None)
    if other is None:
        return None
    from tools.bot_desktop import lease, runtime, sandbox_host

    at = home.parent / other
    used, sleeps, person = _minutes(at), int(runtime.idle_stop_seconds() // 60), lease.human_holds(str(at))
    if used is not None and 0 < sleeps * (runtime.HUMAN_LEASE_ABANDONED_WINDOWS if person else 1) <= used:
        sandbox_host.stop(env, other)
        if person:
            lease.release(profile_key=str(at))
        return None
    if person:
        since = "A person is using it there now."
    else:
        since = f"It was last used {used} minute{'' if used == 1 else 's'} ago" if used is not None else "It is in use"
        since += f", and it is free once nobody has used it for {sleeps} minutes." if sleeps else "."
    return f"Your Company has one Screen, and another Agent has it now, so yours was not started. {since} {MEANWHILE}"
