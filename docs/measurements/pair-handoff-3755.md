# Where the pair handoff's 2000 ms waits came from, and what took them off the path (#3755)

**Verdict of the evidence: NO-GO before the fix.** On revision `35958a48` (`main` `4aa692e1` with #3652's commits),
`./ci.sh install pair-handoff` finished with no run error, caught all 84 expected fixtures, and judged **288 pass, 1
fail, 2 inconclusive** (Actions run 50948002707, evidence
[`pair-handoff-2000ms-rerun/evidence-35958a48.json`](pair-handoff-2000ms-rerun/evidence-35958a48.json)). The one failure
was the continuity window `member page, slow candidate, after an acknowledged write`: **13** member-page requests waited
over 2000 ms (four answered by B in 2007–2077 ms, nine answered by A in 2049–2645 ms). In the `baseline: A alone, no
update` phase all five journeys had many waits over 2000 ms as well (up to 2620 ms).

## What the evidence measured

Times and CPU shares below are from that run's evidence file, on the run's own clock; each CPU is a share of one CPU.
The probe thread asked the five journeys every 100 ms throughout.

### The pre-fault waits on B

Window `437954.7–461698.2` ms, fault at `450284.4` ms (`slow candidate, after an acknowledged write`):

- **What waited.** Four member-page requests were sent 445861–446259 ms (about 4 s before the fault) and answered by B in
  2007–2077 ms. Nine more were sent 448758–449561 ms, before the fault, and answered by A after the failover in 2049–2645
  ms. No member-page request was over 2000 ms on any other journey or in the other failure cases.
- **The 2 s match.** The four B answers peak at 2077 ms, matching the page process's owner read of open Turns
  (`lib/open-turns-read.mjs`, `waitMs = 2000` ms): every Company render on a page process calls the owner's
  `/api/open-turns` and waited up to that whole budget when the owner was loaded. B's own render after the read is tens of
  milliseconds; the wait was the owner read, not database or Engine work.
- **Database and Engine were not the limit.** Over the window the database used 0.24–0.54 CPU (its statements were
  milliseconds each), and the Engine 0.06–0.51 CPU, peaking with the run's own Turn, not with page renders. A Member's Home
  render makes no Engine read on the server (the Engine board parts are read by the browser after hydration); the
  signed-out page makes no database, owner or Engine read at all.
- **Queueing was.** The signed-out page probes, served by B and touching none of those, still waited up to 1125 ms while B
  used as little as 0.43 CPU: B's one Node event loop was draining bursts of member renders that had returned from the
  owner together. The owner's loop (`load.loops.A`) was at busy 1.0 through 447–451 s, with its own gate/API/health probes
  waiting up to 1206 ms. The gateway's own line for the longest member page split its 2645 ms as 1975 ms on B and 662 ms
  on A; it was already slow before the failover.

### The 44–51 s waits on A alone

In the `baseline: A alone, no update` phase (`9268.9–52094.5` ms), around the first baseline Agent Turn (44–51 s):

- **A's loop was saturated, not blocked.** `load.loops.A` read busy **1.0** throughout, with its longest loop delay only
  **35–59 ms** (p99 35–59 ms): callbacks ran promptly, but the next request had to wait its turn in a growing queue.
  A's container used **0.99–1.20 CPU** (one Node thread plus GC/workers); the Engine used **0.75–1.44 CPU** for the Turn; the
  database 0.26–0.32; the proof container (Chromium and probes) 0.41–0.49; GoTrue 0.06–0.13.
- **The probes alone already used most of A's one thread.** In the quiet baseline gate (A alone under the same 50
  requests a second, nothing else asked), A used 0.82–1.15 CPU and its loop 0.52–0.99 busy; every journey answered within
  189–412 ms. Adding the baseline Turn's work (and the tabs) took A over one thread, so all five journeys — including
  `health` and the Add-on's API through the gate — queued together to 2184–2620 ms.
- **What it was not.** The database stayed near 0.3 CPU and PostgREST statements were a few milliseconds; the member page
  path does no Engine read; the proof's own loop stayed at 0.26–0.27 busy with a 37 ms longest delay. So A's waits and B's
  waits share the same root: one Node event loop with no headroom for anything beyond the probes' own request rate, with B's
  worst waits amplified by a 2 s wait on the owner's open-Turns route.

### The baseline's longest wait per journey, before

| journey | longest wait in `baseline: A alone, no update` (ms) | longest in 44–51 s (ms) | requests over 2000 ms |
|---|---|---|---|
| signed-out page | 2236 | 2236 | 19 |
| member page | 2464 | 2464 | 28 |
| Add-on API | 2483 | 2483 | 33 |
| health | 2184 | 2184 | 18 |
| Plan board through the gate | 2620 | 2620 | 42 |

The later quiet baseline gate was clean (longest waits 189–412 ms).

## The fix (in the app)

- **A page process no longer waits 2 s on the owner for open Turns.** `lib/open-turns-read.mjs` now holds a render's owner
  read to **200 ms**; if the owner is overloaded the page draws without open Turns and the sidebar's poll puts a face right
  on its next read. The route the page process calls (`/api/open-turns`) is answered directly in `scripts/web-server.mjs`
  before Next's routing and proxy, and the install's owner key is cached by secret instead of deriving its HMAC on every
  request.
- **The Plan board gate stops asking the auth server who is signed in.** Its route (`app/c/[slug]/plan/addon/[[...path]]/route.ts`)
  now checks the session with the database through `signedInUserWith(db)` (the same check ADR 0069 gave pages), not
  `auth.getUser()` on every one of the probe's 20 gate requests a second.
- **One Role read per gate request.** `lib/route-permissions.mjs` exposes `permissionFor`, returning the permission and the
  Role from one `members` read; `lib/plan-board-gate.mjs` passes the route's `requiredFor` level and reads the membership
  once, where `admitted` used to read it twice through `routePermission` and `standingIn`. `node:http` is imported once.
- **The proxy skips requests with no session cookie.** `proxy.ts` returns at once when there is no `sb-…-auth-token`
  cookie to refresh, so signed-out probes and other cookie-less requests no longer build a Supabase client.

No limit, seed, cadence, hold, runner, journey or fixture changed: seed 3502, 100 ms cadence, 150 s Turn hold, 700 ms
baseline gate, 2000 ms blind limit, standard 4-CPU runner, every broken fixture.

## The fixed runs

All three were `./ci.sh install pair-handoff` on the fixed revision `96b29b58` (`main` `26b37526` with this change),
on standard GitHub-hosted 4-CPU runners, seed 3502, 100 ms cadence, 150 s hold, 700 ms baseline gate and 2000 ms blind
limit, same host placement.

| run (Actions run) | verdict after judging again | continuity failures | longest judged continuity wait (ms) | `member page, slow candidate, after an acknowledged write` longest (ms) | baseline gate longest (ms) | fixtures caught |
|---|---|---|---|---|---|---|
| 1 ([50961730300](https://github.com/growthmora/gtmworks/actions/runs/50961730300)) | 289 pass, **0 fail**, 2 inconclusive | **0** | 1266 (`member page, slow candidate, immediately after commit`) | 829 | 50–183 | 84 / 84 |
| 2 ([50961734596](https://github.com/growthmora/gtmworks/actions/runs/50961734596)) | 289 pass, **0 fail**, 2 inconclusive | **0** | 836 (`member page, slow candidate, after an acknowledged write`) | 836 | 85–250 | 84 / 84 |
| 3 ([50961738902](https://github.com/growthmora/gtmworks/actions/runs/50961738902)) | 289 pass, **0 fail**, 2 inconclusive | **0** | 1225 (`Plan board through the gate, unready candidate, after an acknowledged write`) | 1072 | 62–203 | 84 / 84 |

The same two observations are inconclusive in all three, as in the run before: `coherent pairs: probes, new tab and
voluntary refresh` (one browser visit not observed whole) and `placement: the browser and probes on another host than the
install` (same host, judged apart from the run's verdict). Every `continuity:` verdict passed in all three. All
`access`, `page freshness`, `a page drawn by B draws an Agent mid-Turn working, read from the owner`, `one owner and one
effect per synthetic identifier`, and `single owners` verdicts passed; all 84 expected broken fixtures were caught each
time. Evidence files: [`pair-handoff-3755/evidence-96b29b58-1.json`](pair-handoff-3755/evidence-96b29b58-1.json),
[`pair-handoff-3755/evidence-96b29b58-2.json`](pair-handoff-3755/evidence-96b29b58-2.json), and
[`pair-handoff-3755/evidence-96b29b58-3.json`](pair-handoff-3755/evidence-96b29b58-3.json).

### The baseline's longest wait per journey, before and after

| journey | before (`35958a48`) | after, three runs (ms) | before over 2000 ms |
|---|---|---|---|
| signed-out page | 2236 | 516 / 650 / 703 | 19 |
| member page | 2464 | 871 / 942 / 1028 | 28 |
| Add-on API | 2483 | 677 / 845 / 863 | 33 |
| health | 2184 | 448 / 566 / 626 | 18 |
| Plan board through the gate | 2620 | 822 / 949 / 982 | 42 |

No baseline request went over 2000 ms in any of the three runs (before, 18–42 went over per journey). A's
event loop in the baseline phase was 0.79 / 0.83 / 0.95 busy (before: 0.99), web CPU 0.94 / 1.00 / 1.08 (before: 1.11)
and in the baseline gate 0.56 / 0.60 / 0.66 busy (before: 0.78) and 0.71 / 0.76 / 0.81 CPU (before: 0.93)).


## How to read the evidence

```sh
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-3755/evidence-96b29b58-1.json
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-3755/evidence-96b29b58-1.json --fixtures
node scripts/pair-handoff-report.mjs docs/measurements/pair-handoff-3755/evidence-96b29b58-1.json
```
