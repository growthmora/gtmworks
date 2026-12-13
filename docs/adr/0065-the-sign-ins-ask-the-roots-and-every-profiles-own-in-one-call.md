---
status: accepted
date: 2026-12-13
---

# The sign-ins ask the root's and every profile's own in one call

From finding #3274 (filed from Hermes's answer on #3264 and #3268's CI). It reverses the second call of #3227 and keeps
#384's reading of the sign-ins: the root profile's, in the Company's own Engine
([ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md)), serves every Agent of the Company, and one an older version
left on a profile is read only so the Owner can remove it.

## Context

Since #2478 a Settings part names the Engine read routes it needs and gtmworks's plugin answers them in one call. #3227
(measured in #3216) took each profile's own sign-in status (`/api/providers/oauth?profile=…`, about 20 routes for a
Company of 20 Agents) out of that call: the root's three routes were asked first, and the profiles' own only when the
root's answer lacked a provider, as a second call in series. The plugin answers a batch's routes two at a time in the
Engine's one Python process, so fewer routes was taken as faster.

A Company with Claude alone on the root is a normal Company, and every cold visit of Settings › Providers then waited on
that second round trip. In `tests/settings-engine-fanout.spec.ts`, where each Engine call costs 150 ms and each route
5 ms, #3268's ten repeats put that visit at 786–976 ms and once at 1114 ms, against the 1 s budget Hermes ruled holds for
this Company too (#3264); the same visit with both sign-ins on the root, which made no second call, ran 745–788 ms.

## Decision

The sign-in reads are one call: the root's status, its credential pool and the pool's accounts, and every one of the
Company's profiles' own status (`signInPlan` in `lib/engine-read-plans.mjs`). Every part that reads the sign-ins asks
that same plan in its first call (`readCompanySignIns`, the Providers' `eligible`, the Owner's `modelsPlan`), so no part
asks a profile's sign-in after another's answer. What the answers decide is unchanged: the profiles' are used only when the
root lacks a provider.

## Consequences

- Latency over Engine reads: about 20 more routes ride in a call that is made anyway (114 against 94 in #3268's run), a
  few milliseconds of the plugin's own work and no round trip, on every visit, also where the root holds both sign-ins
  and the profiles' answers go unused.
- `tests/engine-read-plans.test.mjs` and `tests/settings-engine-fanout.spec.ts` count the sign-ins' calls (one, holding
  every profile's route) rather than assert that no profile route is asked.
