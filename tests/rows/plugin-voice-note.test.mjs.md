file: `plugin-voice-note.test.mjs`
promise: An Agent's voice note is spoken by Hermes's own speech with the words alone, in Arabic and in English, so its voice and speed are the ones saved for it (#4567).
promise: A path, a speed or a voice the Agent gives is refused before anything is spoken, and so is a session whose reader cannot play a sound; a sound outside the profile's audio folder is no voice note (#4567).
promise: A voice that is not set up or fails is one plain line that sends the Agent to answer in writing, with no path, key or word of the Engine in it (#4567).
runtime: 0.2 s
also guarded by: docs/engine-probes/voice-and-reactions/probe.mjs (the same on the pinned Engine)
decision: new (#4567)
