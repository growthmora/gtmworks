"""What an Agent's ``execute_code`` prints in the work sandbox is kept as it is kept on the Engine's own machine.
Hermes's session kernel keeps up to ``_RUNNER_CAPTURE_BYTES`` (1 MB) of a cell's output, from which the tool shows the
head and the tail, says so, and saves the whole for the Agent to read. Off the local terminal backend, where every
gtmworks Agent's code runs, the pinned Engine writes the runner with the inline cap, 50 KB, in its place: the rest was
dropped there and the result said ``stdout_truncated: false``. The runner is written with the kernel's own cap instead,
and past it says how much it did not keep, since it saves no file of its own in the sandbox.

What it leans on, in the pinned Engine: ``tools.code_kernel_remote.REMOTE_KERNEL_RUNNER_SOURCE``, a ``str.format``
template with ``{capture_limit}`` and ``{cell_source}``, the ``_clip`` that cell source defines, and
``tools.code_kernel._RUNNER_CAPTURE_BYTES``; the runner is written at a kernel's first cell, after the
``pre_tool_call`` hook of its ``execute_code`` call. The template is rewritten from that hook, not at the plugin's
registration: importing these modules while ``hermes gateway run`` was still importing its own deadlocked its start."""
from __future__ import annotations

import logging

logger = logging.getLogger("gtmworks")

# Read after the cell source, so this `_clip` is the one a cell's output goes through. It is part of a `str.format`
# template: it may hold no brace.
CLIP = r'''
def _clip(text):
    left = len(text) - _CAPTURE_LIMIT
    if left <= 0:
        return text, False
    return text[:_CAPTURE_LIMIT] + "\n[... %d more characters were printed and not kept ...]\n" % left, True
'''


def ready(tool_name: str) -> None:
    """Before an ``execute_code`` call, rewrite the runner's template, once in a process. An Engine with no such
    template is left as it is."""
    if tool_name != "execute_code":
        return
    try:
        from tools import code_kernel, code_kernel_remote as remote
        source, cap = remote.REMOTE_KERNEL_RUNNER_SOURCE, int(code_kernel._RUNNER_CAPTURE_BYTES)
    except (ImportError, AttributeError):
        source, cap = "", 0
    if CLIP in source:
        return
    if "{capture_limit}" not in source or "{cell_source}" not in source:
        logger.warning("gtmworks: an execution's output in the work sandbox is cut at Hermes's inline cap")
        return
    remote.REMOTE_KERNEL_RUNNER_SOURCE = (source.replace("{capture_limit}", str(cap))
                                          .replace("{cell_source}", "{cell_source}\n" + CLIP))
