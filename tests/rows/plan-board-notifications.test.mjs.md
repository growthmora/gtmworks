file: `plan-board-notifications.test.mjs`
promise: The Plan board's notifications without a database (#1377): every kind has its sentence in both catalogues and a filter; a push message is encrypted as RFC 8291's own example and signed as RFC 8292 asks; a push address must be https on a named public host, and a send goes only to a host that resolves to the public internet, never following a redirect; browser keys are checked; each notification goes to every browser its person allowed, in its language, and one its push service says is gone is removed; the service worker shows a push as written only to the person it names while they are signed in to the browser, the neutral line otherwise (no one, another person, or the question failed)
promise, shows the neutral line before anything else it waits for, asks with a deadline, has the Add-on forget the subscription by the push's mark when another person is signed in there and leaves the browser's own as it is (#1799)
promise, shows its own neutral line in the push's language for a push that carries none, and opens its address on a click; a push's mark is the install's for its Company, person, address and registration alone; a push message always fits one push record; the notification socket carries a person's own notifications; a quoted comment shows mentions by name.
promise: An Arabic name is held apart in a notification's English sentence, so no phone or mail app lays the sentence out from the right.
promise: A notification about a comment opens its card at that comment.
runtime: 0.5 s
also guarded by: plan-board-notifications.spec.ts (the same through the gate and in the browser)
decision: new (#1377)
