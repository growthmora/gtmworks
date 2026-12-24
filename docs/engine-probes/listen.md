# Can an Agent hear a recording a person attached in a chat? (#4782)

**Yes, with a tool of gtmworks's plugin that calls Hermes's own function.** Measured on 2026-12-24 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and gtmworks's plugin where the
template mounts them, and the fake model of `engine-stack/`. Run it again with `sh docs/engine-probes/listen/run.sh` (about a
minute); an answer other than the recorded one exits non-zero.

`gtmworks_listen` (`lib/engine/gtmworks-plugin/recordings.py`) calls `tools/voice_mode.py` `transcribe_recording`, the call
dictation makes through `/api/audio/transcribe`, in the scope of the Agent's profile. So the provider, its key, the language and
the vocabulary are those saved in Settings › Voice, and Hermes fits a long recording to the provider's limit itself.

| | Question | Answer |
| --- | --- | --- |
| L1 | No speech-to-text is set up? | Refused, naming Settings › Voice. |
| L2 | A voice note with an Arabic name in a private Conversation, asked about in the message after it? | Heard, whole. |
| L3 | A recording attached in a Team chat? | Heard, whole. |
| L4 | The private Conversation's voice note, named by a person in the Team chat? | Refused: it was not attached in this chat. |
| L5 | What is left of the copies it heard? | Nothing. |

Which file may be heard is told by the `@file:` lines a chat's messages open with, which gtmworks writes for the files it staged.
The speech-to-text here is a command provider of the probe's own (`stt.providers`) that answers how many bytes it was handed, so
no provider's key was used and no real speech was heard.

What the tool leans on: the `session_id` the dispatcher passes a handler, the `platform` of `pre_llm_call`,
`tools.voice_mode.transcribe_recording`, the `messages` table of a profile's `state.db`, and `attachments/` as the place
`file.attach` writes to.
