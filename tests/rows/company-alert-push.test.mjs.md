file: `company-alert-push.test.mjs`
promise: An alert is sent once to every browser the Company's Administrators turned on (#4439): at the first pass, at any hour, urgent, and never again while its fault lasts, also by a worker started again; a push service that does not take it is asked again each pass for an hour, no browser is sent it twice, and one that is gone is forgotten; a person who stopped being an Administrator is sent nothing more.
promise: It says what the bell says and opens the page that puts the fault right, with no key, token or word of the provider, within one push record; no email is asked for.
runtime: 0.2 s
also guarded by: supabase/tests/push_subscriptions.sql (which alerts are still to send, and to whose browsers)
also guarded by: company-alerts.spec.ts (the lane's own worker, and the notification shown and opened)
decision: new (#4439)
