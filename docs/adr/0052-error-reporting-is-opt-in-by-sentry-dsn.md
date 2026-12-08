---
status: accepted
date: 2026-12-08
---

# Error reporting is opt-in by `SENTRY_DSN`, and nothing leaves an install without it

Omar's decision of 2026-12-08 (#2094). Hermes runs a Sentry project for the install's own failures and turns each new
issue into a GitHub issue; the PC lane builds the fix. Nothing changes for an install that does not set the DSN.

## Context

- Every failure is already one JSON line in the web container's log (`docs/production-logs.md`):
  `server_action_failed` for a server action that threw or handled a failure, and `client_error` for what a browser
  reports to `POST /api/client-errors`. Nobody reads that log, so a failure a team member meets reaches Omar by word of
  mouth or is lost.
- Hermes already runs Sentry's `sentry-to-github` job for another product: each new Sentry issue becomes a GitHub issue
  labelled `needs-triage`, which Hermes triages into a fix ticket.
- Sentry's free plan is shared with that other product, so this install may send errors only, with no tracing, replay,
  profiling, browser SDK or source maps.
- [ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md): a limit comes after a real problem. The
  limit here is the install's own: error reporting is off unless the install asks for it.

## Decision

1. **Opt-in by one server setting.** When `SENTRY_DSN` is set in the web app's environment (and the worker's), the
   server starts Sentry's Node SDK (`@sentry/node`) in `instrumentation.ts`, for the `nodejs` runtime only. With the DSN
   unset nothing is imported for it, nothing is sent, and no network call is made. A release install that never sets it
   behaves exactly as before. `SENTRY_DSN` is an optional container value in `.env.install.example`, passed to the web
   and worker containers by name (`lib/install-env.mjs`).
2. **Errors only.** `tracesSampleRate: 0`, no release-health sessions (the SDK's `Http` and `ProcessSession`
   integrations are not started), no session replay, no profiling, no browser SDK, no source-map upload,
   `sendDefaultPii: false`, and this SDK's data collection switched off.
3. **What is sent:** every `server_action_failed` that threw (not one the action handled), every `client_error` the
   browser reported through `POST /api/client-errors` within the route's own limit, every request error Next hands to
   `onRequestError`, and the first failure of each failing run of a worker loop (one event per loop until a pass
   succeeds, so an outage cannot use up the shared quota). The browser never talks to Sentry, and no DSN reaches the page.
4. **Privacy.** A `beforeSend` passes the message, every exception value and every frame's `vars` through the same
   `redact()` as the log (`lib/redact.mjs`). It drops request bodies, cookies, headers, query strings and breadcrumbs.
   Tags carry only the event's kind (`server_action_failed`, `client_error`, `request_error`, `worker_error`), the
   action or path (no query), the Company's slug when the log line already had it, and the install's version. No
   person's id, email, message text or input value is sent.
5. **Nothing leaves an install without the DSN.** The setting names its own Sentry project, so an install that never
   sets it reports nowhere; there is no shared or default endpoint.

## Consequences

- Hermes creates the Sentry project, sets `SENTRY_DSN` on the install, and maps new issues to GitHub after this merges.
  Neither the DSN nor the project is in this repository.
- The free plan's error quota is shared with another product; errors only keeps this install within it.
- Two weeks after it goes live, Omar judges it by the count of failures the team met and the hours from a failure's
  first event to the merge of its fix. If it proves too noisy or too quiet, the tags are where to look first.
