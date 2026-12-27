# Where the pair handoff's time went, and what took it (#3755)

**What #3755 found.** In #3652's gated rerun (revision `5aafc88`, Actions run 50496398230,
[`pair-handoff-gated-rerun.md`](pair-handoff-gated-rerun.md)), A answered the probes alone within 186–528 ms, yet kept
Members waiting over 1000 ms 37 times once the run's own work ran: browser tabs, an Agent Turn, B's start, the failure
cases. The run recorded nothing about the host, so what starved A was not known.

**What took the time.** The install's auth server (GoTrue) kept almost none of its database connections. Every check of
who is signed in (each Plan board request through the gate and each page) opened about five new database sessions. Under
the probes that was **106 new sessions a second**. The database spent **1.3 CPUs** forking and authenticating them, and
GoTrue another 0.3, on the standard 4-CPU runner. A's one event loop was left 0.83 busy with the probes alone, and 0.9–1.0
with anything else. In the failing windows A got only 0.6–0.7 of a CPU while its loop was ready to run.

**The fix.** `docker-compose.install.yml` gives the auth server a pool it keeps: `GOTRUE_DB_MAX_POOL_SIZE` and
`GOTRUE_DB_MAX_IDLE_POOL_SIZE`, both 10, the Supabase CLI's own values for the same image. This changes every install, not
only the proof: each signed-in request stops costing the database a new session. Measured locally on the same GoTrue
image at 20 checks a second:

| auth server's pool | new database sessions per 400 checks | the database's CPU | GoTrue's CPU |
|---|---|---|---|
| as the install set it (unset) | 2002 | 0.99 | 0.45 |
| kept (10, 10) | 3 | 0.03 | 0.07 |

The proof's own candidate in each failure case is now warmed privately before its gate, as the switch's warm-up already
warms B (`warmPrivately` in `scripts/check-install-pair-handoff.mjs`). A case's candidate had served only the signed-out
page to the gate, so the first Members routed to it waited about a second for its first Home.

**Verdict of the evidence: still NO-GO, with the host's starvation gone.** Waits over the limit fell from 46 continuity
failures to 1, 4 and 6 in the three runs since the fix. The database fell from 1.3 CPUs to about 0.25, and A's loop in the
gate from 0.83 busy to 0.52–0.66. What is still over the limit comes from three moments of the handoff, set out in "What
is left" below, not from the install's load. This is evidence, not acceptance: #3498 stays on HOLD.

## How it was measured

The proof now samples where the time goes, every second from the baseline to its end (`scripts/pair-load.mjs`,
evidence `load`):

- each container's CPU and memory, from Docker's one-shot stats;
- the runner's own Chromium and Node, from its `/proc`;
- A's event loop: its delay (most and p99) and how busy it was. A reports this from a route only this install's key reads
  (`lib/event-loop-read.mjs`, `/api/event-loop`). The proof reads it straight at A's address, never through the gateway;
- the probe thread's own loop;
- the database's own account at a quiet moment before the probes, at the gate's start and end, and at the run's end:
  its sessions and commits so far, and its busiest statements (`pg_stat_statements`).

`node scripts/pair-handoff-report.mjs <evidence>` prints two tables from these samples: "Where the time goes" (the busiest
CPUs and each loop beside the baseline, its gate and every window whose continuity failed) and "The database's own
account".

Since #5355 the evidence also keeps, as `slowRequests`, the gateway's own lines of every probe request that waited over half
the blind limit, with the owner read its page's render made: times, status, upstream names and the build only. The report
prints them for each failed window under "Where each slow request's time went".

## The runs, in order

Each is `./ci.sh install pair-handoff` on the standard 4-CPU runner, seed 3502, a 100 ms cadence, the 1000 ms limit (the limit at that run's time) and the
700 ms baseline gate, judged by today's grader. "Install" is the install's containers' CPU without the runner.

| run (revision, Actions run) | what it changed | verdict | continuity failures | gate: database CPU, new sessions/s | gate: A's CPU, loop busy | gate: longest wait (ms) |
|---|---|---|---|---|---|---|
| `2dd3251`, 50502408853 | sampling only | NO-GO, 237 / 49 / 2 | 46 | 1.34, (not read) | 0.80, 0.83 | 172–502 |
| `ff4a494`, 50509558944 | the database's account | NO-GO, 233 / 51 / 4 | 47 | 1.35, 106.4 | 0.82, 0.86 | 151–641 |
| `36dffa3`, 50509666079 | trial: A's CPU weight ×4 | NO-GO, 147 / 9 / 132 (gate dirty) | held back | 1.35, 84.8 | 0.91, 1.00 | 958–1763 |
| `aab3c1f`, 50515908332 | **the auth server's pool** | NO-GO, 282 / 5 / 1 | 1 | 0.21, 0.3 | 0.69, 0.52 | 48–156 |
| `58aebe0`, 50520140906 | A's loop read alone | NO-GO, 284 / 4 / 0 | 4 | 0.24, 0.3 | 0.79, 0.61 | 145–284 |
| `a88adcc`, 50524824020 | each case's candidate warmed | NO-GO, 281 / 6 / 1 | 6 | 0.27, 0.3 | 0.82, 0.66 | 197–384 |

What each run showed:

1. **`2dd3251`.** A's loop was 0.83 busy in the gate with no long stall: its most delay was 68 ms. It was saturated, not
   blocked. The host ran at 3.2–3.7 of 4 CPUs, with the database the biggest share at 1.3. The runner's browser was at
   most 0.3, so the browser was not the cause, and moving it off the host would not have helped.
2. **`ff4a494`.** With nothing asked the install used 0.2 CPU, the database 0.04, so the database's load was all the
   requests'. Its statements took 0.37 CPU-seconds a second, while it opened 1910 sessions in 17.9 s. The steady pools
   (PostgREST 11, the Add-on 5) did not change, and GoTrue held no connection between snapshots.
3. **`36dffa3`.** Giving A four times the default CPU weight (`cpu_shares`) got it slightly more CPU (0.91), but its loop
   reached 1.0 busy and the gate went dirty. A's one thread was the limit, not the share it was given. The change was
   reverted.
4. **`aab3c1f`.** With the pool kept, the database fell to about 0.2 CPU and GoTrue to 0.05. New sessions fell to 0.3 a
   second, and A's loop in the gate to 0.52 busy. Continuity failures fell from 46 to 1, a member page at 1009 ms. That
   request was routed to the slow candidate just before it froze and was answered by A once the freeze was seen. Three
   start-up checks failed because the proof read the candidate's event loop during its start audit, which counts any
   connection to it. The candidate's loop is no longer read.
5. **`58aebe0`.** Four waits over the limit, none from the host: A's loop was at most 0.71 busy and stalled at most 54 ms
   in those windows. In "slow candidate, after an acknowledged write" and "unready candidate, during commit" the slow
   member pages were answered by the candidate itself, 994–1136 ms to their first byte, seconds before any fault. They
   were a freshly started candidate's first renders of a Member's Home.
6. **`a88adcc`.** The warmed candidates' cases passed but one, and the six waits over the limit had three causes, none
   the host's load (below, "What is left"). The database stayed at 0.27–0.34 CPU and 0.3 new sessions a second.

## Where the time goes, in `a88adcc`'s evidence

The evidence file is [`pair-handoff-load/evidence-a88adcc.json`](pair-handoff-load/evidence-a88adcc.json), the run's own
file compacted as #3652's are. Every table below is drawn from it:

```sh
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-load/evidence-a88adcc.json            # every verdict
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-load/evidence-a88adcc.json --fixtures # all 82 fixtures caught
node scripts/pair-handoff-report.mjs docs/measurements/pair-handoff-load/evidence-a88adcc.json              # these tables and the rest
```

Each CPU is a share of one CPU: the mean over the window, then in brackets its most in any one second. The runner's own
container is the one with a generated name. A loop is the most it held a request up, its p99 (ms) and how busy it was.

| window | failing journeys (longest wait ms) | busiest CPUs | A loop (most / p99 / busy) | probe thread loop |
|---|---|---|---|---|
| baseline (A alone, no update) | (none failed) | web 1.08 (1.47); gtmworks-engine-first 0.53 (1.42); silly_elgamal 0.45 (1.4); db 0.3 (0.49) | 168 / 118 / 0.94 | 40 / 35 / 0.25 |
| baseline gate (A alone under the probes, nothing else asked) | (none failed) | web 0.82 (1.01); silly_elgamal 0.35 (0.4); db 0.27 (0.53); runner chromium 0.19 (0.24) | 54 / 45 / 0.66 | 17 / 14 / 0.14 |
| warm-up to recovery | member page 1202, Plan board through the gate 1135 | web 0.7 (1.2); silly_elgamal 0.46 (1.26); gtmworks-pair-candidate 0.35 (1.07); db 0.34 (0.57) | 160 / 160 / 0.68 | 76 / 50 / 0.2 |
| slow candidate, after an acknowledged write | signed-out page 1068, member page 1249, Add-on API 1050, Plan board through the gate 1179 | web 0.7 (1.1); silly_elgamal 0.38 (0.99); gtmworks-pair-candidate 0.33 (0.87); db 0.32 (0.47) | 78 / 48 / 0.74 | 31 / 30 / 0.22 |

| between | seconds | new sessions a second | commits a second | busiest statements (share of one CPU, calls, ms a call) |
|---|---|---|---|---|
| before the probes → after 5 s with nothing asked | 5.3 | 0.6 | 12.7 | 0.04 postgres 1× 190.8 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.00 service_role 3× 1.0 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."c; 0.00 service_role 3× 0.7 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p; 0.00 service_role 3× 0.6 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p |
| the gate's start → the gate's end | 17.4 | 0.3 | 300.5 | 0.09 authenticated 173× 8.9 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 authenticated 721× 0.3 ms: WITH pgrst_source AS ( SELECT "public"."members"."role" FROM; 0.01 postgres 1× 179.5 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.01 authenticated 347× 0.5 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S |
| after 5 s with nothing asked → the run's end, before the probes stop | 736.5 | 0.8 | 303.3 | 0.13 authenticated 7444× 13.2 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.02 authenticated 30938× 0.4 ms: WITH pgrst_source AS ( SELECT "public"."members"."role" FROM; 0.01 authenticated 14855× 0.6 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 plan_board 36937× 0.2 ms: select public.plan_board_on($1::uuid,$2::timestamptz) as "on |

## What is left: three causes, none of them the host's load

In `58aebe0` and `a88adcc`, nine of the ten waits over 1000 ms came from one of three moments of the handoff. The tenth
(`58aebe0`'s unready candidate during the commit) was a candidate's cold first render, which warming has removed since.
In every window A's loop was at most 0.74 busy, apart from the Screen's wake below.

1. **The Screen woken during the overlap** (`a88adcc`, 251 s). The sandbox rose to 0.9 CPU and A's loop was 0.99 busy
   for two seconds, with one 160 ms stall, while A relayed the Screen's stream (`lib/screen-stream.mjs`). The Plan board
   through the gate, which only A serves, waited up to 1135 ms. A's own loop carries the stream's bytes.
2. **A page process's first burst after a commit** (`a88adcc`, 185 s and 378 s). Once routed Members, the candidate
   answered its first second of member pages in 1.0–1.2 s. That was true even of a candidate warmed with three renders of
   each page. The waits fell back under a second within about a second.
3. **A read held by a frozen candidate** (`aab3c1f`, `a88adcc`). A read sent to B just before it froze waits until the
   watcher has seen the freeze (360–480 ms after the fault) and the candidate is killed (0.9–1.3 s after it). A then
   draws it, under the burst of every read the freeze held: 841 ms on B and 399 ms on A in `a88adcc`.

## Left alone, and why

- **A's CPU weight.** It was measured and did not help (run 3).
- **The page read's own time limit at the gateway** (`proxy_read_timeout` with `proxy_next_upstream` in
  `scripts/pair-routing.mjs`). A frozen candidate's reads already go on to A once it is killed, 0.9 s after the fault.
  A time limit short enough to matter would also cut a healthy page whose stream pauses, and once bytes reach the browser
  nginx cannot send the request again. The waits it would have shortened came from the candidate's cold first renders,
  which warming removed.
- **The member page's own reads** (`company_page_reads`, 5–9 ms of database time each). They are a fraction of what the
  session churn cost, and they are not what kept Members waiting.

## The three causes, taken on (`7624545`)

The work found above, taken off Members' requests:

- **The Screen's wake.** In `a88adcc`, A got only 0.66–0.71 of a CPU while its loop was 1.0 busy, and the sandbox rose
  to 0.9 CPU as the Screen started. A's loop was waiting for the host, not stuck relaying the stream: a loop held by its
  own work would have used a whole CPU. The fix: the Agents' sandbox weighs a quarter of every other container
  (`cpu_shares: 256` in `scripts/engine-template.yml`). It changes every install. An idle server is still all the
  sandbox's, up to its own limit; under contention, the pages Members wait on come first.
- **A page process's first burst after a commit.**
  - At the switch, B had drawn Home only once, in its private checks, before Members were routed to it. It is now
    warmed privately as each failure case's candidate is (`warmPrivately`).
  - In the cases, the proof's own socket watcher ran beside the candidate, and in `a88adcc` it took 0.35–0.41 CPU
    (`gtmworks-pair-candidate-sockets`). That was during the 378 s burst on B and the 386 s burst on A.
  - It now samples every 50 ms instead of 20. It writes a line only when what it saw changed, and one a second
    whatever it holds. Measured beside the same load in a cloud session, that is about half its CPU (37–41 ticks against
    68–89 in 9 s) and 171 lines against about 450.
  - Both readers of its lines, `reachedCandidate` and `heldConnection`, answer the same from the thinned lines as from
    every sample (`tests/pair-held-write.test.mjs`).
- **A read held by a frozen candidate.** Left as it was. The watcher's 300 ms limit and the kill are the proof's own
  failover. A direct kill of a paused container takes about 130 ms on an idle machine. The time it took on the runner
  is the host's load, which the two changes above relieve.

### The runs

| run (revision, Actions run) | verdict | continuity failures | baseline gate: longest wait (ms) | gate: A's CPU, loop busy | gate: `company_page_reads`, ms a call |
|---|---|---|---|---|---|
| `a88adcc`, 50524824020 (before) | NO-GO, 281 / 6 / 1 | 6 | 197–384 | 0.82, 0.66 | 8.9 |
| `7624545`, 50559184502 | NO-GO, 286 / 1 / 1 | **0** | 25–84 | 0.57, 0.41 | 3.6 |
| `70f4975`, 50562392879 | NO-GO, 282 / 6 / 0 | 5 | 54–158 | 0.83, 0.66 | (as `a88adcc`) |

In `7624545` (run 50559184502) every `continuity:` verdict passes, on a clean baseline, and all 82 fixtures are caught. The longest wait from
warm-up to recovery was 335 ms (the member page). Across every continuity window it was 616 ms, the member page in
"slow candidate, after an acknowledged write".
The evidence is [`pair-handoff-load/evidence-7624545.json`](pair-handoff-load/evidence-7624545.json), compacted as the
others are, and judged to the same verdicts as the run's own file.

**Read it with care: that runner was faster.** In the baseline gate, which none of the three changes touches, the
database's busiest call took 3.6 ms against 8.9 ms, and A's loop was 0.41 busy against 0.66. The Screen's wake took 1.26
CPU at its peak and nothing waited over 150 ms, so the sandbox's weight was not tested under contention there. The run
shows the proof can pass whole. It does not show which change made the difference.

**Its one failure is new, and not this ticket's.** "candidate start-up: private signed-in checks" failed: `1 private
checks wrote`, a `POST /rpc/touch_member_activity`. Since #3757 (`34fc95f`), every Company page a process draws notes
its reader as active (`lib/company-reader.ts`), the install's own private check as the Owner included. The proof is
right to fail it. It is filed as #3766. The one inconclusive line ("coherent pairs", a browser visit not observed whole)
was inconclusive in `a88adcc` too.

**The second run did not hold.** `70f4975` (run 50562392879) changes only names in the watcher and its test. It ran on a
runner as slow as `a88adcc`'s, with A's loop 0.66 busy in the gate, and failed 5 continuity verdicts, waits of 1003–1214
ms (`pair-handoff-load/evidence-70f4975.json`). Every one fell where all four CPUs were busy at once:

- **The voluntary refresh (221.9 s).** The proof's browser loaded 45 files from B. The runner's container rose to 0.97
  CPU and its Chromium to 0.8, while B's member pages took 1.0–1.1 s.
- **The Screen's wake (225–228 s).** The sandbox still reached 0.97 CPU. A got 0.7–0.8 while its loop was 1.0 busy, and
  B's member pages took up to 1214 ms.
- **The cases after a commit (378 s and on).** B's member pages took 1.0–1.1 s for about a second.

A weight moves CPU between containers that all want it; it cannot make room on a host that is full. The proof's own work
(its container, Chromium and probe thread) took 1–1.4 of the runner's four CPUs in those seconds, on the same host as
the install it measures.

### What is left

The changes here stand on their own:
- the sandbox gives way to Members' pages;
- the proof's own watcher costs about half what it did;
- B is warmed before the switch, as the doc already said it was.

They do not make the proof pass on the standard runner. What the finding's step 2 named for this cost is the remaining
step: run the proof's browser and probes off the install's host, on the isolated Docker machine the install lane already
knows (`scripts/ci-install-machine.sh`), so the install's four CPUs are the install's. That changes the proof, not the
product. #3755's line stays open for it.

## The browser and probes, separated from the install (built, not yet run)

The proof's browser and probes can now run on another host than the install they measure. The install keeps its four CPUs.

- **The driver.** `scripts/pair-driver.mjs` runs Playwright's browser server and the same probe thread (`scripts/pair-probes.mjs`), on the driver host.
- **The proof's side.** The proof stays on the install's host, where it reads Docker, the gateway's log and the database as before. It drives the driver over one WebSocket: `PAIR_DRIVER=ws://<address>:<port>/<token>`, passed by name through `./ci.sh install pair-handoff`.
- **Where the driver may listen.** Only on loopback or a private network's address (10/8, 172.16/12, 192.168/16, fc00::/7). It refuses a wildcard, a public address or a name.
  - Playwright's browser server listens on the same address, on a second port of its own, which the proof's host must reach too.
- **The driver's secrets.**
  - The token is the socket's path, compared in constant time. The browser server's own path is sent only over that socket.
  - Neither is written to the evidence or the log, and an error the evidence keeps has both taken out.
  - A frame too large, or any error, ends that socket alone.
  - When the proof's socket closes, the probes stop and the browser closes.
- **The two clocks.** The proof measures the offset between them (the reading with the shortest round trip) at the start and the end, and keeps both. The probes' samples land on the run's own clock, as its own thread's do.
  - A wait is measured on the driver's clock alone. Only a sample's place against its window's bounds depends on the offset.
- **Placement is recorded, never assumed** (`scripts/pair-placement.mjs`). Each side's host is read from its own kernel: the install's in its gateway's container, the browser and probes' by the driver.
  - "Placement: the browser and probes on another host than the install" passes only for two different boot ids, with the clock read at both ends within 50 ms (round trip and drift).
  - The same boot id, an identity not read or a clock not trusted is inconclusive for that claim.
  - A container shares its host's boot id. So a second container on the runner, or the Docker-in-Docker machine on loopback (`scripts/ci-install-machine.sh`), reads as the same host. Measured in a cloud session: a container on this machine printed the machine's own boot id.
  - **The limit of that claim.** A boot id shows another kernel, not that the two kernels' machines share no physical CPU, as two VMs on one physical server would. The evidence keeps each side's CPU count and model for review.
- **The claim is judged on its own** (`separateClaims` in `scripts/pair-handoff-verdict.mjs`). It is beside the run's verdict and never part of it: what the journeys did is the run's verdict, as before.
- **Two controls, recorded in every run, must each be held back as inconclusive, never passed** (`heldBack`): "placement control: the browser and probes on the install's own host" and "…on a host not identified". The install area's fixture check requires both, as it requires every broken fixture. Both are in evidence format 3755.
- **Without a driver, the run changes in one way only.** The browser and probes run in the proof's process, as before, and the placement is recorded as `same host` (`evidence.placement.where`), which does not block the run's verdict; every other inconclusive verdict does. The seed (3502), the cadence (100 ms), the baseline gate (700 ms), the 2000 ms limit, every journey and every broken fixture are the same either way.
- **Tests.**
  - `tests/pair-driver.test.mjs` runs both sides on one machine. The probes keep their cadence on the proof's clock, and the browser server starts once, its address reaching the proof only over the socket, and closes when the proof goes. A wrong path, a wildcard or public address, an oversized frame and an unknown ask are each refused without harm, and the placement is inconclusive.
  - The node lane has no browser, so that test uses a stand-in for Playwright's browser server. Driving a real Chromium through the driver (`chromium.launchServer` in the driver, `chromium.connect` from the proof, a page loaded) passed in the cloud session that built it.
  - `tests/pair-placement.test.mjs` covers the identity reads and the verdict.
  - `tests/pair-handoff-verdict.test.mjs` covers the claim judged apart and its controls.

**No separated run yet, and why.** No approved isolated second host is available to this proof, so a separated run has not been made; a run on the install's own host records its placement as `same host` and still judges its journeys. A separated run needs all of these:

1. A second machine with its own kernel and its own CPUs. Two jobs on GitHub-hosted runners are two VMs, but neither can reach the other without a public listener or a tunnel service.
2. A private network path between the two hosts, both ways: from the driver host to the install's gateway, and from the install's host to the driver's two ports.
3. The install's origin (`APP_ORIGIN`, `http://localhost:3000` in the lane) reaching that gateway from the driver host under the same name, so the browser's cookies and the Server Actions' origin check are the install's own.
4. Nothing on either host listening publicly, and no new credential, spend or setting.

The question is on #3755.
