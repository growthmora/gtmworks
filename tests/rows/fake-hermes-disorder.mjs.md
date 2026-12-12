file: `fake-hermes-disorder.mjs`
promise: browser helper: the disorderly mode of the fake Engine, off unless `FAKE_ENGINE_DISORDER` holds a seed; it delays HTTP answers and the chat socket's frames from that seed, and swaps frames of different reads, never the events of one session (#2756)
runtime: —
also guarded by: `fake-hermes-disorder.test.mjs`
decision: helper
decision, new (#2756)
