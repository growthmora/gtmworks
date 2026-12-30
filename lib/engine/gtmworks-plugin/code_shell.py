"""An Agent's Python code starts where the chat, or the sub-agent, that runs it works.

The sandbox reads where code works from the commands that start it, which run from the root: it takes the folder in the
environment Hermes keeps of the terminal between commands (sandbox/work-shell). Two things left another folder there after a
sub-agent's ``cd``:

- Hermes gives each ``delegate_task`` child a shell of its own on the terminal it shares with its parent, and sets it for the
  child's ``terminal`` alone (tools/terminal_tool.py). The child's ``execute_code`` ran with the parent's, so a file its code
  made by name was in its parent's folder, and the child's ``read_file`` did not find it.
- Hermes runs a file tool in the folder the last command of the shared terminal ended in, the child's, and that folder is what
  it then keeps for the parent: the parent's next code ran in the child's.

So before the code, one command is run from the folder Hermes resolves this task's relative names in, in the task's own shell.
"""
from __future__ import annotations

import logging
from contextlib import nullcontext

TOOL = "execute_code"

logger = logging.getLogger(__name__)


def _scope(task: str):
    """Over ``ssh``: the task's own shell, once a command in it has said where the task works."""
    from terminal_backends import workspace_paths as paths
    from terminal_backends.environment import shell_state_scope
    from terminal_backends.lifecycle import ensure_task_env
    from tools.terminal_tool import _shell_state_chain

    if paths._terminal_env_type_for_task(task) != "ssh":
        return nullcontext()
    chain = _shell_state_chain(task)
    scope = (lambda: shell_state_scope(chain)) if chain else nullcontext
    env = ensure_task_env(task)
    if env is not None:
        with scope():
            env.execute("true", cwd=str(paths._resolve_path_for_task(".", task)), timeout=10)
    return scope()


def wrapped():
    """The middleware: an Agent's code is told where it works; every other call goes on as it was."""
    def code_shell(*, tool_name="", args=None, next_call=None, task_id="", **_kwargs):
        scope = nullcontext()
        if tool_name == TOOL:
            try:
                scope = _scope(str(task_id or "default"))
            except Exception:  # noqa: BLE001 - the code runs as Hermes has it
                logger.warning("gtmworks: code was not given its folder", exc_info=True)
        with scope:
            return next_call(args)
    return code_shell
