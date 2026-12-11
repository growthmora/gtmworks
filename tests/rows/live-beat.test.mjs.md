file: `live-beat.test.mjs`
promise: The Conversation's live read writes a beat after 20 s of silence, well under nginx's default 60 s read timeout, which the gateway lifts to an hour for this route, and goes on with the Turn's next line once it comes, never starting the Turn's read again; a read that fails or is let go fails or lets go the Turn's (#2512).
runtime: 0.2 s
also guarded by: components/live-steps.test.tsx (the page skips the beat), install-proxy.test.mjs (the gateway's timeout)
decision: new (#2512)
