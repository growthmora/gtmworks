file: `video-provider.test.mjs`
promise: The Engine's own video backend (#3707, the Models slice) is read and picked through its toolset picker: only a row that can run now is offered, never the Nous row, the read-back is the answer, an Administrator reads and applies one to every Agent with an Agent that cannot use it named and not written, and a new Agent starts with the main Agent's.
runtime: 1 s
also guarded by: video-provider.spec.ts (the picker on Settings › Tools)
decision: new (#3707)

## Cases

| `video-provider.test.mjs` "the Engine names the video backend in use and only the rows it can use now, never the Nous row" | stays | Added with #3707. The driver offers only ready rows and leaves the Nous row out with its sign-in present, writes the Engine's row and reads it back, refuses a row the Engine does not know, and answers a stale Engine's kept value as a mismatch. |
| `video-provider.test.mjs` "an Administrator reads and applies the Company's video backend to every Agent; an Agent that cannot use it is named, not written" | stays | Added with #3707. The Company read lists the main profile's ready rows and each Agent's value; the apply writes and logs each Agent, names one that cannot use the row as missing, and refuses a row not offered, the Nous row, a Manager, a malformed value and no Engine. |
| `video-provider.test.mjs` "a new Agent starts with the main Agent's video backend in the worker path" | stays | Added with #3707. The worker's path gives a new profile the main Agent's `video_gen.provider`, as it does the image backend. |
