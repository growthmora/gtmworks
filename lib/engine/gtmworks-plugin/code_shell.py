"""An Agent's Python code starts where the chat, or the sub-agent, that runs it works.

The sandbox reads where code works from the commands that start it, which run from the root: it takes the folder in the
environment Hermes keeps of the terminal between commands (sandbox/work-shell). An Agent and its sub-agents share the
terminal, and after a sub-agent's ``cd`` another folder stood there:

- Hermes gives each ``delegate_task`` child a shell of its own on that terminal, and sets it for the child's ``terminal``
  alone (tools/terminal_tool.py). The child's ``execute_code`` ran with the parent's, so a file its code made by name was in
  its parent's folder, and the child's ``read_file`` did not find it.
- Hermes runs a file tool in the folder the last command of the shared terminal ended in, the child's, and that folder is what
  it then keeps for the parent: the parent's code ran in the child's, each time while the child's file tools ran beside it.

So each run of code has a shell of its own, which no other command writes, seeded from the task's. One command is run in it
first, from the folder Hermes resolves this task's relative names in.
"""
from __future__ import annotations

import logging
import shlex
import uuid

TOOL = "execute_code"

logger = logging.getLogger(__name__)


def _started(task: str):
    """Over ``ssh``: the terminal and the shells of one run of code, once a command in them has said where the task works."""
    from terminal_backends import workspace_paths as paths
    from terminal_backends.environment import shell_state_scope
    from terminal_backends.lifecycle import ensure_task_env
    from tools.terminal_tool import _shell_state_chain

    if paths._terminal_env_type_for_task(task) != "ssh":
        return None
    env = ensure_task_env(task)
    if env is None:
        return None
    chain = (f"code:{uuid.uuid4().hex}", *_shell_state_chain(task))
    with shell_state_scope(chain):
        env.execute("true", cwd=str(paths._resolve_path_for_task(".", task)), timeout=10)
    return env, chain


def _ended(env, chain) -> None:
    """The run's own shell, and the folder the sandbox kept of it, are not needed again: /tmp there is memory."""
    shell = env._task_snapshot_path(chain[0])
    folder = shell.removesuffix(".sh").replace("/hermes-snap-", "/hermes-folder-")
    env.execute(f"rm -f {shlex.quote(shell)} {shlex.quote(folder)}", cwd="/", timeout=10)


def wrapped():
    """The middleware: an Agent's code is told where it works; every other call goes on as it was."""
    def code_shell(*, tool_name="", args=None, next_call=None, task_id="", **_kwargs):
        started = None
        if tool_name == TOOL:
            try:
                started = _started(str(task_id or "default"))
            except Exception:  # noqa: BLE001 - the code runs as Hermes has it
                logger.warning("gtmworks: code was not given its folder", exc_info=True)
        if started is None:
            return next_call(args)
        from terminal_backends.environment import shell_state_scope
        env, chain = started
        try:
            with shell_state_scope(chain):
                return next_call(args)
        finally:
            try:
                _ended(env, chain)
            except Exception:  # noqa: BLE001 - a file left in the sandbox's memory goes with the sandbox
                logger.warning("gtmworks: a run of code left its shell behind", exc_info=True)
    return code_shell
