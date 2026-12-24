"""An Agent's Python code (Hermes's ``execute_code``) works in the Agent's own folder, and ends when nobody waits for it.

Hermes tells the Agent that its code runs in the session's working directory. Over the ``ssh`` backend it does not: the
code's process starts in a folder of its own under /tmp (tools/code_kernel_remote.py ``_spawn_remote_kernel``), so a file
the code named ``report.xlsx`` was made where neither the Agent's terminal nor its file tools look, in the sandbox's
memory, and went with that folder when the chat closed, its code ran out of time or a fifth chat ran some. And what the
person attached was not found by its name. The process is started detached, so when a person pressed Stop, or the Engine
restarted, the code ran on: Hermes sends its kill from the thread that was just stopped, which ends that command as well.

``sitecustomize`` imports this in every Python the sandbox starts, before the program itself is read; it does something
only in Hermes's own folder. What it needs is in two files there that the login shell keeps (work-shell): ``folder``, where
the chat's terminal works, and ``waited``, made anew each time Hermes asks whether the code has ended, and taken away once
it has its answer.
"""

import os
import re
import select
import shutil
import signal
import time

# Hermes asks every half second, and gives one ask twenty seconds.
UNASKED = 30.0


def _abandoned(folder: str) -> bool:
    try:
        return time.time() - os.stat(os.path.join(folder, "waited")).st_mtime > UNASKED
    except OSError:
        return False


def _watch(folder: str, code: int) -> None:
    """Beside the code, in a process of its own: a thread would make every fork of the code's warn."""
    process = os.pidfd_open(code)
    while not select.select([process], [], [], 5)[0]:
        if _abandoned(folder):
            # The code's own processes with it: Hermes started it in a group of its own (work-shell).
            for sign in (signal.SIGTERM, signal.SIGKILL):
                os.killpg(os.getpgid(code), sign)
                if select.select([process], [], [], 5)[0]:
                    break
    # Hermes removes the folder of code it ends itself, once it has read the last answer there. One nobody comes back for,
    # after a restart of the Engine, is removed here.
    time.sleep(2 * UNASKED)
    shutil.rmtree(folder, ignore_errors=True)


def begin() -> None:
    folder = os.getcwd()
    if not re.fullmatch(r"/tmp/hermes_(rkernel|exec)_[0-9a-f]+", folder):
        return
    try:
        with open(os.path.join(folder, "folder"), encoding="utf-8") as named:
            os.chdir(named.read())
    except OSError:
        pass
    if "/hermes_rkernel_" not in folder:
        return
    code = os.getpid()
    # Twice forked, so the code has no child it did not start.
    first = os.fork()
    if first:
        os.waitpid(first, 0)
        return
    try:
        if not os.fork():
            os.setsid()
            os.chdir("/")
            _watch(folder, code)
    finally:
        os._exit(0)
