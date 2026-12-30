"""A voice or music file the Agent has as a video's reference audio. Hermes's own ``video_generate`` reads the image and
video files a call names out of the work sandbox and hands the provider a ``data:`` URL, but has no such reader for
``reference_audio_urls``: off the local terminal backend it refuses a path, so an Agent could not use a voice or music
file it had just made, or one a person attached. The same guarded reader Hermes uses for the videos reads the audio too:
only a file in the sandbox whose bytes are audio, up to 50 MiB, or one in the Engine's own media caches, never another
file of the Engine's disk. The call's own words are left as the Agent wrote them, so its Steps show the path.

What it leans on, in the pinned Engine: ``tools.video_generation_tool._confine_reference_media``, which
``_handle_video_generate`` calls by name with the call's media, ``tools.image_source`` (the resolver) and
``tools.context.run_async``."""
from __future__ import annotations

import json
import logging

logger = logging.getLogger("gtmworks")


def register() -> None:
    """Put the audio read ahead of Hermes's own check, once in a process. An Engine with no such check is left as it is."""
    try:
        from tools import video_generation_tool as video
        from tools.context import run_async
        from tools.image_source import ImageResolutionError, _is_local_terminal_backend, resolve_local_source_to_data_url
        check = video._confine_reference_media
    except (ImportError, AttributeError):
        logger.warning("gtmworks: a video's reference audio cannot be read from the work sandbox", exc_info=True)
        return
    if getattr(check, "reads_audio", False):
        return

    def confine(media, task_id):
        audios = media.get("reference_audio_urls")
        if audios and not _is_local_terminal_backend():
            read = []
            for one in audios:
                try:
                    read.append(run_async(resolve_local_source_to_data_url(one, task_id, permitted=("audio",))))
                except ImageResolutionError as exc:
                    return json.dumps({"error": f"Could not read the reference audio {one}: {exc}"}, ensure_ascii=False)
            media["reference_audio_urls"] = read
        return check(media, task_id)

    confine.reads_audio = True
    video._confine_reference_media = confine
