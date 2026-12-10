file: `dictation.test.mjs`
promise: The Engine's speech route (#160): one recording posted for the Agent's own profile with the install key, its words returned, an empty transcript as silence, a refused key, the pinned image's missing speech-to-text provider as unavailable, an unreachable Engine, a body that is not an audio data URL never sent, the profile's `stt.language` read from its config, its longest recording read from `voice.max_recording_seconds` as Hermes Desktop reads it (1 to 600 seconds, else the Engine's 120; #1481)
promise, and no log line carrying the recording.
runtime: 0.1 s
also guarded by: fake-hermes.mjs (the route the driver calls)
also guarded by; dictation.spec.ts (the route on the app)
decision: new
