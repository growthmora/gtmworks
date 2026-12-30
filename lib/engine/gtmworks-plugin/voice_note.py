"""An Agent's voice note (#4567, spec #4560): the words it wants to say, spoken in its own saved voice, in the chat.

Hermes speaks: ``tools/tts_tool.py`` ``text_to_speech_tool`` with the words alone, the call "Read aloud" makes through
``/api/audio/speak`` (lib/engine/speech.mjs), so the voice, its speed and its provider are the profile's saved ones, or the
Engine's own when none is saved, and the sound lies in the audio folder Hermes keeps for the profile. Hermes's own tool
stays off (ADR 0042, ``tts``): it takes a path on the Engine's disk, a speed and a voice from the Agent. This tool takes
words and nothing else, so there is no path to refuse later: one that comes is refused here, before anything is spoken.

A chat draws the note from this tool's own answer in the session (lib/reply-voice-notes.mjs), with the words the call carried,
so an Agent hands nothing over and no copy of either is kept. A Routine's result and a Card's summary reach their readers
as text, so there the answer names the file for a ``MEDIA:`` line, as any other file is handed over. A chat's answer names
the file too, apart from what the chat draws: Hermes's own tool gives its Agent the path, and without it a narration could
not go into a video. A command that names it gets the sound in the work sandbox (told_files.py).
"""
from __future__ import annotations

import json
import logging
import re
from pathlib import Path

from . import surface

logger = logging.getLogger(__name__)

TOOL = "gtmworks_voice_note"
SCHEMA = {
    "name": TOOL,
    "description": ("Send a voice note: your words, spoken in your own saved voice, played in your reply. Only when a "
                    "person asks for one or your instructions say so. Give the words alone, in the language to be spoken, "
                    "as you would say them: no Markdown and no addresses. The voice and its speed are saved for you, and "
                    "where the sound is kept is not yours to choose. The answer names the sound's file, for other work "
                    "of yours that needs it."),
    "parameters": {
        "type": "object",
        "properties": {"text": {"type": "string", "description": "The words to say."}},
        "required": ["text"],
    },
}

# What Hermes says of a profile with no voice it can use, as lib/engine/speech.mjs `noVoiceEngine` tells it: no provider,
# a provider's package not in the image, or its key not set.
NOT_SET_UP = re.compile(r"No TTS provider available|not installed|\b[A-Z][A-Z0-9_]+ not set\b|No \w+ credentials found")
WORDS_ALONE = "Give the words alone, as text: a path, a voice or a speed is not taken. Nothing was recorded."
IN_WRITING = " Tell the person so in one line, and answer in writing."
UNAVAILABLE = "No voice is set up for you, so the voice note was not recorded. An Administrator sets one up in Settings." + IN_WRITING
FAILED = "The voice did not answer, so the voice note was not recorded." + IN_WRITING
NOT_HERE = "Your answer is read here as plain words and no sound can be played, so nothing was recorded. Answer in writing."
SENT = ("The voice note is in your reply, with its words under it. End with one short line: no file name, and not its words "
        "again. To use the sound in other work, such as a video's narration, name its path from `files` in a command.")
HAND_OVER = "Hand it over: write each of these lines alone on a line of your answer, and the words you said under them."

# The kinds of session (surface.py) whose reader is given a chat's reply, and those given words that may name a file.
CHATS = ("tui", "cli")
WRITTEN = ("cron", "kanban")


def _refused(error: str) -> str:
    return json.dumps({"success": False, "error": error}, ensure_ascii=False)


def send(args, *, platform: str, speak=None, folder=None) -> str:
    """The words spoken into the profile's audio folder, or one line saying why not. `speak` and `folder` are Hermes's own
    (a test gives its own)."""
    if not isinstance(args, dict) or set(args) != {"text"} or not isinstance(args["text"], str) or not args["text"].strip():
        return _refused(WORDS_ALONE)
    if platform not in CHATS + WRITTEN:
        return _refused(NOT_HERE)
    if speak is None:
        from tools.tts_tool import _default_output_dir as folder, text_to_speech_tool as speak
    try:
        said = json.loads(speak(args["text"]))
    except Exception:  # noqa: BLE001 - whatever stopped the voice, the Agent answers in writing
        logger.warning("gtmworks: a voice note was not recorded", exc_info=True)
        return _refused(FAILED)
    if said.get("success") is not True:
        return _refused(UNAVAILABLE if NOT_SET_UP.search(str(said.get("error") or "")) else FAILED)
    files = [Path(one) for one in said.get("file_paths") or [said.get("file_path") or ""]]
    kept = Path(folder()).resolve()
    if not all(one.is_file() and one.resolve().parent == kept for one in files):
        logger.warning("gtmworks: a voice note is not in the profile's audio folder")
        return _refused(FAILED)
    if platform in CHATS:
        return json.dumps({"success": True, "voice_note": [one.name for one in files], "files": [str(one) for one in files],
                           "note": SENT}, ensure_ascii=False)
    return json.dumps({"success": True, "lines": [f"MEDIA:{one}" for one in files], "note": HAND_OVER}, ensure_ascii=False)


def register(ctx) -> None:
    ctx.register_tool(name=TOOL, toolset="gtmworks", schema=SCHEMA, description=SCHEMA["description"],
                      handler=lambda args, **kwargs: send(args, platform=surface.platform_of(str(kwargs.get("session_id") or ""))))
