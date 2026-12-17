file: `fetch-retry.test.mjs`
promise: A read (GET or HEAD) sent on an idle keep-alive connection that the server closes as it arrives, as a reload of the gateway does, fails with a bare fetch and is answered once through `lib/fetch-retry.mjs`, sent again on a fresh connection; a write cut the same way fails and is sent once, never again, nor is a read its caller gave up on or a connection never made retried (#3591).
runtime: 0.3 s
decision: new
