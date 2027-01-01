file: `device-app-offline.spec.ts`
promise: Cut off for two minutes while a reply runs and a draft is written, the Device app says so and since when, its screens still open, and once the install answers the reply is whole, the draft is there and a message sent in the cut stands once in the Engine (#5796).
promise: With the install stopped, a new window opens a Conversation read before, marked as last read, and reads it again once the install is back (#5796).
promise: A new build during a draft is offered and does not load the page; once the message is sent and answered the page takes it (#5796).
promise: After signing out, and for another person on the same browser, nothing read before is shown (#5796).
promise: A release taken by its line while what the page holds cannot go over the load has the browser ask the person first (#5796).
runtime: 40 s
also guarded by: components/install-reach.test.tsx and components/device-kept.test.tsx (each rule by itself)
also guarded by: page-loads-itself.spec.ts (what goes over a load, through both doors)
decision: new (#5796)

## Cases

| `device-app-offline.spec.ts` "cut off for two minutes while a reply runs and a draft is written, the app says so and goes on; back, the reply is whole, the draft is there and a message sent meanwhile stands once in the Engine" | stays | New (#5796): Two minutes of a real browser off its network over a running Turn: the live read, the router, the draft, the queue and the Engine's own count of a message meet only in the whole app. |
| `device-app-offline.spec.ts` "with the install stopped, a new window opens a Conversation read before, marked as last read, and reads it again once the install is back" | stays | New (#5796): The service worker, its kept files and the kept reads open a window that no component test has, with every request refused as by a server that is not there. |
| `device-app-offline.spec.ts` "a new build during a draft does not load the page, which offers it; once the message is sent and answered the page takes it" | stays | New (#5796): The word of a takeover on the page's socket, the worker's update and the page's own load are only together in the running app. |
| `device-app-offline.spec.ts` "after signing out, and for another person on the same browser, nothing read before is shown" | stays | New (#5796): The session cookie, the browser's storage and the sign-out route of a real browser, for two people. |
