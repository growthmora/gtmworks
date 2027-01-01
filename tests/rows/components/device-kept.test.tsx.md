file: `components/device-kept.test.tsx`
promise: The Device app keeps the last answer of each screen's read, sixty of them, and gives it only while the install does not answer, with the time it was read; one request lost is asked again, and a read the install itself says failed is given as it is (#5796).
promise: A Conversation opens with the newest messages its transcript read, and that read itself is never answered from the browser (#5796).
promise: What was read for one person is given to no other, and is forgotten as they sign out, are sent to sign in, or another person reads (#5796).
promise: A read still on its way when what was read is forgotten, or the Device app turned off, in this tab or another, is not kept after it, and of two reads of one chat that cross the one asked last is kept (#5796).
runtime: —
also guarded by: device-app-offline.spec.ts (with the service worker, in a new window and after signing out)
decision: new (#5796)
