file: `hermes-voice.test.mjs`
promise: The list of voices is read for the profile, for ElevenLabs alone, with the Engine's own line kept when it cannot offer one, and refused, failed and unreachable are states; the sample is the Engine's own sound as a data URL, with the text alone sent (the saved voice and speed do it)
promise; a provider that cannot speak (none, its package missing or its key not set) is no voice engine, told apart from a sound that failed (#1482)
promise, a refused key and an Engine away are states, a sound past the 4 MB reading cap is too large, and text the Engine would refuse is never sent.
promise: (#162)
runtime: 0.2 s
also guarded by: agent-voice.test.mjs (the service)
also guarded by; agent-voice.spec.ts (the page)
decision: new
