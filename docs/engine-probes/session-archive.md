# Does the pinned Engine mark a session archived within a save's budget? (#1098)

**Yes, by more than ten times.** Measured on 2026-12-01 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`, on a host of 4 cores.

The budget is the one a save in Settings is held to: its confirmed state back within 2 s (#661). Spec #1089 builds
archive and restore of a Conversation as a write in the Engine at the click only if this check passes; it does, so #1098
builds it.

Run it again with `sh docs/engine-probes/session-archive/run.sh` (about eight minutes, most of it bringing the host to
a load average of its core count): it stands up the throwaway Engine of `docs/engine-probes/engine-stack/`, runs
`session-archive/probe.mjs`, prints the lines below and removes everything it made. A write that is not taken, a mark the
Engine's list does not then hold, or any time over 2 s exits non-zero.

## What was timed

Profile `alpha` holds 21 sessions, each made by a Run as a Conversation's is (`gtmworks-<uuid>`, its first message
stored by the Engine itself). Each write goes through gtmworks's own driver (`lib/engine/sessions.mjs`, `markSession`):
`PATCH /p/alpha/api/sessions/<id>` on the Run API listener with `{archived: true|false}`, as an archive from a list
sends it. Twenty in one act are sent at once, as `lib/conversation-session-marks.ts` sends them, so gtmworks's own
limit of eight open calls to one listener (`lib/engine/transport.mjs`, `callLimit`) is part of the time. A time is from
the first write sent to the last answer; after each act the Engine's own session list is read and must hold the new
mark on every session written. Twenty rounds of each, quiet, then again with every core of the host busy.

| Act | Quiet: p50 / p95 / max | Busy (load 4.2 on 4 cores): p50 / p95 / max |
| --- | --- | --- |
| Archive one | 4 / 5 / 5 ms | 4 / 8 / 9 ms |
| Restore one | 4 / 6 / 6 ms | 4 / 5 / 8 ms |
| Archive twenty | 99 / 107 / 108 ms | 75 / 102 / 150 ms |
| Restore twenty | 80 / 84 / 84 ms | 64 / 87 / 120 ms |

The slowest act of three runs on this host was 193 ms (twenty archived, quiet, in the first run).

The answers that are not a mark: a session the Engine does not hold answers 404, which the driver reads as `missing`;
a profile the Engine does not know answers `missing` too.

## Verdict

Within the budget. The archive mark becomes the Engine session's own, written at the click (#1098); the worker's
"Conversation archive marks" loop and the columns that carried its work are switched off. A Conversation whose session
the Engine does not hold yet is one the Engine did not take: the person is told, and nothing of it changes.
