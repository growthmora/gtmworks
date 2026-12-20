file: `fetch-retry.test.mjs`
promise: A read (GET or HEAD) sent on an idle keep-alive connection that the server closes as it arrives, as a reload of the gateway does, fails with a bare fetch and is answered once through `lib/fetch-retry.mjs`, sent again on a fresh connection; a write cut the same way fails and is sent once, never again, nor is a read its caller gave up on or a connection never made retried (#3591); and a response body read slower than its socket ends still delivers whole without undici's uncaught paused assertion, a body stream error is logged once with its address and no query and reaches the reader, and cancelling the body cancels the source (#3893).
runtime: 0.7 s
decision: new
