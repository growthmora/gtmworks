file: `diagnostics-sentry.test.mjs`
promise: Error reporting is off unless `SENTRY_DSN` is set (the SDK is never loaded)
promise; a throwing action and an accepted client error each send exactly one Sentry event with the four tags, a report over the route's limit sends none; `beforeSend` redacts the message, every exception value and every frame's `vars` and drops request data and breadcrumbs; only server modules import the reporter and no browser SDK is installed (ADR 0052, #2094).
runtime: 1 s
also guarded by: —
decision: new
