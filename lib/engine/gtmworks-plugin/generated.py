"""An Agent's generated image or video, copied into its own folder of the Company's work folder (#2396).

Hermes keeps what ``image_generate`` and ``video_generate`` make in the profile's cache on the Engine's own disk
(``agent/provider_media.py``, ``cache/generated/images`` and ``cache/generated/videos``). Every other tool an Agent uses
runs in the Work sandbox, which reads ``/work`` and not the Engine's disk, and an install turns the ssh backend's file sync
off (``scripts/engine-managed.yml`` ``terminal.ssh_sync_files: false``, #393), so the ``agent_visible_image`` Hermes adds
for an image names no file there (``tools/image_generation_tool.py`` ``_postprocess_image_generate_result``). The same
holds for a video, which Hermes does not post-process at all.

This module copies that one file into ``/work/<profile>/generated/images/<name>`` (or ``generated/videos``) through the
Library's own sandbox write (``library.py`` ``upload``), and names that path in Hermes's own ``agent_visible_image``
field. Only the file the tool just made is read: a path outside the profile's own generated folder is never copied.

Hermes's ``post_tool_call`` is observer-only and ignores what a plugin returns; ``transform_tool_result`` is the hook
that may replace a result (``model_tools.py`` ``_apply_transform_tool_result_hook``). So this runs there, in one hook on
``image_generate`` and ``video_generate``. A copy that fails leaves the result as Hermes gave it, with one line saying the
file is not in the work folder.
"""
from __future__ import annotations

import asyncio
import json
import os
import threading
import time
from pathlib import Path

from . import library

TOOLS = ("image_generate", "video_generate")
# The result field Hermes gives the file it made, and the profile cache folder it is in.
FIELD = {"image_generate": "image", "video_generate": "video"}
KIND = {"image_generate": "images", "video_generate": "videos"}
# The work folder as the Agent's terminal, files and Apps name it (library.WORK); a test can put it elsewhere.
WORK = library.WORK
# The video provider's own download cap (agent/video_gen_provider.py save_url_video max_bytes); an image is the Library's
# 25 MB cap. A file over its cap is a failed copy, and the result says the file is not in the work folder.
VIDEO_LIMIT = 200 * 1024 * 1024
NOTE = "The generated file is not in your work folder, so your terminal and Apps cannot open it."
# Hermes abandons a hook callback at plugins.hook_callback_timeout (30 s by default) and then suppresses that callback for
# 60 s, so a copy that outlives it loses both the path and the failure line. Keep the copy under Hermes's own deadline,
# with a margin, and under library._run's 120 s so its own timeout never fires first.
HOOK_SECONDS = 30.0
MARGIN_SECONDS = 5.0
LONGEST_COPY_SECONDS = 115.0


def _answer(result):
    if isinstance(result, dict):
        return result
    try:
        answer = json.loads(result) if isinstance(result, str) else None
    except ValueError:
        return None
    return answer if isinstance(answer, dict) else None


def _generated(tool_name: str, answer: dict, home: str) -> Path | None:
    """The file the call made, when it is a successful result and a file of the profile's own generated folder."""
    if answer.get("success") is not True:
        return None
    named = answer.get(FIELD[tool_name])
    if not isinstance(named, str) or not os.path.isabs(named):
        return None
    root = (Path(home) / "cache" / "generated" / KIND[tool_name]).resolve()
    try:
        path = Path(named).resolve()
    except OSError:
        return None
    return path if path.parent == root and path.is_file() else None


def _run(call):
    """Await the copy: on this thread's loop when it has none, on a short-lived loop of its own otherwise."""
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(call())
    box = {}

    def runner():
        try:
            box["value"] = asyncio.run(call())
        except BaseException as error:  # noqa: BLE001 - given back to the caller, as asyncio.run raises it
            box["error"] = error

    thread = threading.Thread(target=runner, daemon=True)
    thread.start()
    thread.join()
    if "error" in box:
        raise box["error"]
    return box["value"]


def _deadline() -> float:
    """Seconds the copy may take: below the Engine's effective hook deadline, so its failure line comes back in time."""
    seconds = HOOK_SECONDS
    try:
        from hermes_cli.config import load_config_readonly
        plugins = (load_config_readonly() or {}).get("plugins")
        if isinstance(plugins, dict) and plugins.get("hook_callback_timeout") is not None:
            seconds = float(plugins["hook_callback_timeout"])
    except Exception:  # noqa: BLE001 - an unread setting leaves Hermes's default in place
        pass
    if seconds < 0:  # Hermes treats a negative setting as its default, never as no cap
        seconds = HOOK_SECONDS
    if seconds == 0:  # Hermes runs the callback with no timeout
        return LONGEST_COPY_SECONDS
    if seconds <= MARGIN_SECONDS:
        return seconds / 2
    return min(seconds - MARGIN_SECONDS, seconds * 0.8, LONGEST_COPY_SECONDS)


def _left(end: float) -> float:
    """What is left of a copy's deadline, never negative."""
    return max(0.0, end - time.monotonic())


async def _copy(profile: str, kind: str, path: Path) -> dict:
    """One file into the profile's generated folder, its two folders made first when they are not there."""
    end = time.monotonic() + _deadline()
    # The dial runs on a daemon thread joined for what is left, so a workspace that never answers cannot outlast the
    # deadline (library._dial with a timeout). The rest is cancelled on expiry; library._run kills its ssh client, so no
    # copy outlives the result.
    command = await library._dial(profile, timeout=_left(end))
    async with asyncio.timeout(_left(end)):
        return await _write(profile, kind, path, command, end)


async def _write(profile: str, kind: str, path: Path, command: list[str], end: float) -> dict:
    folder = ""
    for part in ("generated", kind):
        try:
            await library.make(profile, folder, part, command=command, work=WORK, timeout=_left(end))
        except library.Exists:
            pass
        folder = f"{folder}/{part}" if folder else part
    size = path.stat().st_size

    async def chunks():
        with open(path, "rb") as file:
            while chunk := file.read(64 * 1024):
                yield chunk

    limit = VIDEO_LIMIT if kind == "videos" else library.LIMIT
    # shortcut: the copy runs inside Hermes's hook budget (30 s by default); a very large video can pass it and be
    # abandoned, and then the result says the file is not in the work folder. Upgrade when Hermes lets a hook ask for more.
    return await library.upload(profile, folder, path.name, size, chunks(), command=command, work=WORK, limit=limit,
                                timeout=_left(end))


def filled(tool_name: str, result, profile: str, home: str):
    """The result with the work folder's path in ``agent_visible_image``, or with its one line when the copy failed."""
    answer = _answer(result)
    if answer is None:
        return None
    visible = answer.get("agent_visible_image")
    if isinstance(visible, str) and visible.startswith(f"{WORK}/{profile}/"):
        return None  # already the work folder's copy, so a second transform writes nothing
    path = _generated(tool_name, answer, home)
    if path is None:
        named = answer.get(FIELD[tool_name])
        if answer.get("success") is not True or not isinstance(named, str) or not os.path.isabs(named):
            return None
        text = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)
        return text.rstrip("\n") + "\n" + NOTE
    try:
        copied = _run(lambda: _copy(profile, KIND[tool_name], path))
    except Exception:  # noqa: BLE001 - a copy that failed leaves Hermes's result and adds its line
        text = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)
        return text.rstrip("\n") + "\n" + NOTE
    payload = dict(answer, agent_visible_image=f"{WORK}/{profile}/{copied['path']}")
    return json.dumps(payload, ensure_ascii=False)
