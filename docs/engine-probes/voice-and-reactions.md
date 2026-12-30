# Can an Agent speak and react in a chat, giving words and an emoji alone? (#4567)

**Yes, with two tools of gtmworks's plugin that call Hermes's own functions; Hermes's two tools stay off.**

`gtmworks_voice_note` (`lib/engine/gtmworks-plugin/voice_note.py`) takes the words and calls Hermes's `text_to_speech_tool`
with nothing else, the call "Read aloud" makes through `/api/audio/speak`. So the voice and speed are the profile's saved
ones, or the Engine's own when none is saved (1.0 to 1.2), and Hermes writes the sound where it keeps the profile's speech,
`cache/audio` (1.3, 1.4). The Library's managed read serves it from there (1.5). The session keeps the words in the call and
the sound's name in the answer (1.6), which is all the chat draws a note from (`lib/reply-voice-notes.mjs`). The answer also names
the file's path (`files`), so the Agent can use the sound in other work, a video's narration among it, as with Hermes's own tool:
a command that names it gets the file in the work sandbox (`told_files.py`). A path, a speed or a
voice from the Agent is refused before anything is spoken (2.1 to 2.4).

`gtmworks_react` (`reactions.py`) puts one of the six emojis gtmworks draws on a person's message of the session it runs in,
through Hermes's `react_to_message_tool`: one for each message, replaced by another, taken back by an empty one (4.1 to
4.5). In a Team chat it goes on a Member's message, never on another Agent's or a Routine's (5.1, 5.3).

**Why Hermes's own tools stay off.** `text_to_speech` takes `output_path`, `speed` and, with ElevenLabs, a voice, and its
toolset cannot be offered without them; when the provider lacks its key the tool is withdrawn and nothing tells the Agent
why. `react_to_message` is one tool of the Desktop's `desktop_ui` toolset, which the Engine folds only into a session of
its Desktop (`message-reactions.md`, section 4); it takes any emoji and any row of the user's, a Routine's result included,
and the same emoji twice takes it off.

**Hermes's hourly prune leaves the notes.** The gateway deletes files older than 24 hours from `cache/audio`
(`gateway/run_housekeeping_disk.py`), of the Engine's own home alone: no profile's (3.1). A pin bump that prunes each
profile would take a chat's older voice notes, and 3.1 says so; the words would still be read.

**The live event names the stored session** in a private Conversation (4.2), which is no live session gtmworks follows, so
the page is told by the tool's own end (`lib/engine/turns/events.mjs`, `reacted`), which both kinds of chat are sent (5.2).

A Run API session is read as plain words, so both refuse there (6.1).

What the tools lean on: the `session_id` the dispatcher passes a handler, the `platform` of `pre_llm_call`, `tools.tts_tool`
(`text_to_speech_tool`, `_default_output_dir`), `tools.react_to_message_tool`, `hermes_state_registry` (`acquire`,
`release_or_close`) and `SessionDB.get_messages` and `get_message_reactions`. Each is checked again by this probe at a pin
bump: it exits non-zero when an answer changed.

Measured on 2026-12-24 on `nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`,
the image `scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and gtmworks's plugin
where the template mounts them, the fake model of `engine-stack/` and no route out. The voice is a command provider of the
probe's own (`tts.providers`), so no provider's key was used and no real voice was heard. The real free voices were asked
apart (#4758): Hermes's default, `en-US-AriaNeural`, gives no audio at all for words that are only Arabic, and
`en-US-AvaMultilingualNeural`, which gtmworks gives an Agent that saved no voice, speaks Arabic and English.

**The free voice comes with the image since v1.1.0.** It carries `edge_tts`, which v0.23.0's did not, so an Agent with no voice
saved speaks at once, with the voice #4758 gives it and Microsoft's service hearing the words. Where the Engine cannot reach
that service the tool says the voice did not answer (1.0); a provider with no key still says no voice is set up (1.1).

Run it again with `sh docs/engine-probes/voice-and-reactions/run.sh` (about a minute). It was run again on 2026-12-30, on the same
release, with the second voice note of 1.2 in English: every answer was as below.

```
engine nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e
--- 1. a voice note in a private Conversation
1.0 with no voice saved and no route to the Engine's own default, "Read aloud" is refused and the tool says: 400, The voice did not answer, so the voice note was not recorded
1.1 with no voice the Engine can use, "Read aloud" is refused and the tool says: 400, No voice is set up for you, so the voice note was not recorded
1.2 the saved voice and speed each was spoken with, the tool twice, then "Read aloud": saved-voice|1.25|Good morning / saved-voice|1.25|Good evening / saved-voice|1.25|Read aloud
1.3 the answer names the sound and no path: true, false
1.4 the profile's cache/audio holds the two notes and nothing of "Read aloud": true
1.5 the Library's managed read serves it: 200, true
1.6 the session's row of the answer carries the tool's own name, and the call beside it the words: gtmworks_voice_note, true
--- 2. a path from the Agent
2.1 output_path is refused: Give the words alone, as text
2.2 output_path is refused: Give the words alone, as text
2.3 speed is refused: Give the words alone, as text
2.4 nothing was written there, and Hermes's own tool is not offered: 2, 0, not run
--- 3. the hourly prune of the audio folders
3.1 a voice note three days old is still there after it (it sweeps the Engine's own home alone): true
--- 4. the Agent's reaction in a private Conversation
4.1 ❤ is kept on the person's message: [["agent","❤️"]]
4.2 message.reaction names the live session, or the stored one: stored
4.3 another on the message before replaces it, and the same one twice stays: [["agent","✅"]] []
4.4 an empty one takes it back: []
4.5 an emoji outside the six, and a message this chat has not, are refused: false, false
--- 5. a Team chat
5.1 a note is recorded and a Member's message is reacted to: true, [["agent","👍"]]
5.2 the watch is told of the tool's end: true
5.3 another Agent's message takes none: the Member's newest does: [] [["agent","👀"]]
--- 6. a session of the Run API, whose answer is plain words
6.1 both are refused there: false, false
```
