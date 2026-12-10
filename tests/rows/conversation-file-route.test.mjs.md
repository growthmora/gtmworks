file: `conversation-file-route.test.mjs`
promise: A Conversation's file route plays the video or sound an Agent made (#2481): a `Range` request is answered 206 with `Content-Range` and only the bytes asked for (a start-end, an open end, a tail, an end past the file)
promise, no Range is the whole file inline with `Accept-Ranges`, a range past the end is 416 and a malformed or many-ranged one the whole file; an image and any other file are served as before whatever Range is asked for, a Range is honoured only for the same bytes (an `ETag`, and `If-Range` against a file replaced between two requests answers whole)
promise; and too large, not-now and missing answer 413, 503 and 404.
runtime: 0.3 s
also guarded by: conversation-engine-files.spec.ts (the route in the real app)
also guarded by, attachments.test.mjs (the headers)
decision: new (#2481)
