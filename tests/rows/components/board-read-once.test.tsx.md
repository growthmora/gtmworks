file: `components/board-read-once.test.tsx`
promise: A read of the Company's boards that began after the moment the live stream names is not made a second time as the stream opens; one that began before it, or before a stream cut and followed again, is, once (#4510)
promise, a stream that opens while the board is being read waits for the answer to say when that read began.
runtime: 1 s
also guarded by: board-stream.test.mjs (the moment the server names)
decision: new (#4510)
