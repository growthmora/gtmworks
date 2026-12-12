file: `fake-hermes-disorder.test.mjs`
promise: The disorderly fake Engine (#2756) is off unless `FAKE_ENGINE_DISORDER` holds a seed; a seed draws the same delays every time, each from what is delayed and how many of it came before, none past the most; the events of one session keep their order while two sessions' frames swap and a send's answer may land after its Turn's end under some seed, and the same seed replays the same order
promise; two calls' answers may pass each other, a close waits for the frames before it, and an HTTP answer, a streamed one with its chunks in order, goes out late by its delay, its ids taken out of what it draws by
runtime: 0.1 s
also guarded by: `disorder.test.mjs` (the nightly run of it)
decision: new (#2756)
