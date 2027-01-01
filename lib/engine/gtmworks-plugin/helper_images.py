"""A picture an Agent attaches for its sub-agent reaches it (#5934).

Hermes's ``delegate_task`` reads each of a task's ``images`` on the Engine's own disk (agent/subagents/child_run.py
``_build_child_goal_message``). An Agent works in the work sandbox and names a ``/work/…`` path, which is not there: Hermes
logged "skipped 1 unreadable image(s)", started the sub-agent on the words alone and told the Agent nothing, so a review of a
picture was made blind.

So, before the call runs, each picture under ``/work`` is read where the Engine has the work folder, through no link
(plan.py ``_work_file``), put in the profile's own picture cache by Hermes's own function, and named there in the call. The
sub-agent's tools open it at that path too: ``vision_analyze`` reads the cache, and told_files.py brings a file of it into
the sandbox. A picture that cannot be read stops the call and is named, for the Agent to correct. A web address, a data
address and a picture the Engine has go on as they were written.

Hermes clears that cache of its main home alone (gateway/run.py ``housekeeping_media_caches``, v1.1.0), never an Agent's. The
copies made here have a name of their own, one for each picture, and those older than the day Hermes gives its own go when the next one is put there.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
from pathlib import Path

from . import plan

logger = logging.getLogger(__name__)
TOOL = "delegate_task"
# What Hermes itself reads of a picture in a sandbox (tools/image_source.py _MAX_INGEST_BYTES).
LARGEST = 50 * 1024 * 1024
KEPT_SECONDS = 24 * 3600
COPIES = "helper_"
# What Hermes does not read from a disk (agent/subagents/child_run.py _is_image_url).
ADDRESSES = ("http://", "https://", "data:image/")


class Unreadable(Exception):
    """A picture of the call that the sub-agent would not see."""


def _engine_path(named: str) -> str:
    """The path the Engine reads this picture at, a copy made for one of the work folder."""
    path = named.strip()
    if path.startswith(ADDRESSES):
        return named
    if not path.startswith(f"{plan.WORK}/"):
        if os.path.isfile(path):
            return named
        raise Unreadable(path)
    try:
        from gateway.platforms.base import cache_image_from_bytes
        from utils import unlink_files_older_than
        name, data = plan._work_file(path, LARGEST) or ("", b"")  # Hermes's function refuses what is no picture, as no bytes are
        # The sub-agent is told each picture's path: its own name there tells two of them apart.
        name = re.sub(r"[^\w.-]+", "-", name)[-50:]
        saved = Path(cache_image_from_bytes(data))
        kept = saved.with_name(f"{COPIES}{hashlib.sha256(data).hexdigest()[:16]}_{name}")
        os.replace(saved, kept)
        unlink_files_older_than(kept.parent, f"{COPIES}*", KEPT_SECONDS)
    except Exception as error:  # noqa: BLE001 - no picture, or no room for it: said, as the sub-agent would not see it
        logger.warning("gtmworks: a picture for a sub-agent was not kept: %s", type(error).__name__)
        raise Unreadable(path) from error
    return str(kept)


def _with_engine_paths(holder: dict, unread: list[str]) -> dict:
    """The call or the task with its pictures where the Engine reads them; what is no list of paths is Hermes's to refuse."""
    images = holder.get("images")
    images = [images] if isinstance(images, str) else images
    if not isinstance(images, list):
        return holder
    there = []
    for one in images:
        try:
            there.append(_engine_path(one) if isinstance(one, str) and one.strip() else one)
        except Unreadable as error:
            unread.append(str(error))
    return {**holder, "images": there} if there != images else holder


def brought(args) -> dict | None:
    """The hook's answer for a call of ``delegate_task``: its pictures named where the Engine has them, a refusal that names
    those it cannot read, or None when there is nothing to change."""
    if not isinstance(args, dict) or str(args.get("action") or "spawn").strip().lower() != "spawn":
        return None
    unread: list[str] = []
    changed = {}
    if (whole := _with_engine_paths(args, unread)) is not args:
        changed["images"] = whole["images"]
    tasks = args.get("tasks")
    if isinstance(tasks, str):  # Hermes takes the list written as JSON too (tools/delegate_tool_tasks.py)
        try:
            tasks = json.loads(tasks)
        except ValueError:
            tasks = None
    if isinstance(tasks, list):
        read = [_with_engine_paths(task, unread) if isinstance(task, dict) else task for task in tasks]
        if read != tasks:
            changed["tasks"] = read
    if unread:
        return {"action": "block", "message": (
            f"No sub-agent was started, as it would not see these pictures, which cannot be read: {', '.join(dict.fromkeys(unread))}. "
            f"Name each by the full path of an image file under {plan.WORK} (no link, at most {LARGEST // 1024 ** 2} MB; copy it "
            "there first if it is elsewhere), or by its web address, and call again.")}
    return {"action": "modify", "args": changed} if changed else None
