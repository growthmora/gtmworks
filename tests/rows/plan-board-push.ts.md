file: `plan-board-push.ts`
promise: browser helper: the browser's push for the Plan board's tests, as headless Chromium has none: a stand-in subscription with its own keys for the page, and the service worker's showNotification watched as it settles, and one kept across page loads as a push service keeps it (#2078), so a test reads the registration's notifications only after Chrome has displayed them (a read in between makes Chrome delete the notification, #1833, #2101); one copy for the desktop notifications' spec and the phone's
runtime: —
also guarded by: —
decision: helper
decision, new (#2101)
