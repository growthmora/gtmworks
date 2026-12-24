# Simultaneous Members: the first measured report (#3080)

**On the pinned Engine, no level passed.** The first Member's 20-sample level was stopped by its time limit after 6 of
its 21 rounds. From opening their Conversation until Send could be pressed took 100 s at p50, while every stage the
ticket judges passed in the rounds that ran. A short pinned run (3 samples) misses its first target, First visible real
messages, already at 1 Member (p95 1055 ms) and at 3 Members (2051 ms).

**On the fake Engine, a deterministic simulation: highest level passed 1 Member, first target unmet 3 Members, First
visible real messages (p95 1533 ms against 1 s).**

**Judged again under #3104** (below, [How a level is judged](#how-a-level-is-judged-3104)): the reports above were
written before each journey was judged on its own samples and before delivery evidence was recorded view by view. Replayed,
their timing verdicts do not change, and no level of theirs passes: a level they passed is now inconclusive, its delivery
not verified. Their measurements are kept as they were recorded.

Neither run is a production capacity figure: both ran on one 4-core cloud sandbox, on the browser suite's lane, with
synthetic data. The reports name their build as `9678cfc with uncommitted changes`: this pull request's branch while
the report was written.

Rollout is not recommended from this report. The Open to Send pressable wait on the pinned Engine (filed in #3028) and
the 3-Member message read are still open. Repeat the workload after their fixes and compare against these reports
(below).

## How it is run

One command, on the browser suite's own lane (its local Supabase stack seeded with synthetic data only, and the app's
production build): stop `cloud:up` first, then `bash scripts/local-db.sh`, then

```sh
node scripts/member-load.mjs --engine fake   --levels 1,3 --samples 20   # the default
node scripts/member-load.mjs --engine pinned --levels 1,3 --samples 20
```

`scripts/member-load.mjs` lists every option: the ramp (`--levels`, starting with one Member, at most 6 levels and as
many Members as the seed has writers), the samples per stage and level, the model's hold (`--model-ms`), a deliberate
fault (`--fault`), a baseline to compare with (`--baseline <report.json>`), and the hard stop (`--max-errors`,
`--max-load`, `--level-seconds`). The report is written as `<out>/<name>.md` and `.json` (default
`playwright-report/member-load/`), whether the targets are met or not. No real customer data, paid provider, public
load, outside action or added infrastructure is used.

- **The fake Engine** (`--engine fake`) is the lane's `tests/fake-hermes.mjs`, holding each Turn's model call for the
  chosen time, and until the page has seen the Turn begin, for at most 15 s (#4572): a page slower than the hold shows
  as a long Turn start, and its wait is in the model's time. The recovery round, and a run whose starts are removed, keep
  the chosen time alone. It is the deterministic coverage. A pull request runs it with 3 samples, and checks only what
  cannot be flaky (`tests/member-load.spec.ts`).
- **The pinned Engine** (`--engine pinned`) is `nousresearch/hermes-agent:v0.23.0` as published (digest
  `sha256:adb7890…c002`), unmodified, stood up by `docs/engine-probes/engine-stack/stack.sh` with this release's
  managed configuration and gtmworks's plugin mounted as `scripts/engine-template.yml` mounts them. It runs on an
  internal network with no route out (the command refuses `STACK_INTERNAL=0`), and answers from the stack's local fake
  model, which holds each answer the time asked. The stack is removed at the end, also when the run fails or is stopped;
  a run that finds any of it left says what and ends in failure.

**The workload** (`tests/member-load/workload.ts`):

- **Agents.** Two, Lead (the main Agent) and Mona, each on an Engine profile of its own.
- **Members.** Each in a browser context of their own, signed in as a seeded Member of RS Learning. Each private
  Conversation, with one of the two Agents in turn, is made the product's way and holds three earlier messages and
  replies: its Engine session is a populated one. Mona is shared with every Member of the run, as an Owner shares an
  Agent.
- **The shared busy Conversation.** Lead's Team chat, which every Member reads, holds earlier notes and is kept busy by
  a Turn running the whole run.
- **One round.** Every Member of the level at once opens the Team chat, then their own Conversation. They read its
  messages, send a message carrying a unique marker (`ml-xxxxxxxx`), see the Engine begin the Turn and the model answer,
  and see the reply drawn.

**What is timed.** Times are taken in the page by `tests/member-load/in-page.mjs`, from the existing socket flow as the
page reads it (ADR 0046, `/api/conversation-live`):

- **The actual Turn start** is the first view of the Turn on the live read that says when it began, never the placeholder
  view a waiting send gets first.
- **Turn end** is the live read's end line.
- **The model time** is the fake model's own time on the Turn's calls.

**Opens.** Rounds take turns between cold opens (nothing kept in the tab) and warm ones (the tab's copy of the last
read, as a Member coming back). The first round holds one Member's live read back 3 s, to check recovery after one
delayed read. Its samples are marked delayed and replayed, and judged by what was drawn, not by their time: a message or
reply never drawn on the page that held its read back is lost work, whatever a later open draws.

**Delivery check.** After each level, every Member reads again: their own Conversation (scrolling up for earlier rows),
the Team chat, and the next Member's Conversation, of which they must see not one row. The Engine's stored session is read
too. Each marker and its reply must be drawn exactly once, only where its readers are, and in order. Every one of these
views is required. A private Conversation is read only once its own read settled (the transcript's `aria-busy`), so rows a warm
reload draws from its kept copy are never taken for the reread, and a read that settled empty is evidence of loss; the
Team chat is drawn by the server from a fresh read on each open. One the
workload could not have (a page that did not answer or settle within 15 s, a read that failed and left an earlier copy,
an Engine read that failed, a Conversation with no Engine session recorded) is recorded as missing with its reason, and
leaves the level inconclusive, never passed and never proven lost (#3104). So is the Member's own Conversation when it
was read neither to every message and its reply nor back to its first message within 60 s; a row such a partial view drew
twice, to the wrong reader or out of order still fails the level. The peek at the next Member's Conversation counts as a
refusal only when the app answers not found; any other answer, or a page that never settled, is missing, and any row it
drew fails the level. An Administrator reads every Conversation in the Company (#3902), so the Owner's open of the next
Member's Conversation is no peek: it is a view of one of its readers, read whole as the Member's own is (#3935).

**Hard stop.** After each round, the run stops at more errors than allowed, a load average past twice the cores (or
`--max-load`), under 10% memory free, or a level past its time. Pressure read after a level's last round does not start
the next level. A stop is reported with its reason. A round that has started runs to its end, so a level can run a little
past its time (1003 s against 900 s below). The spec's fault check proves the measure, not capacity, so the load average
does not stop it; its other stops still apply.

**Open to Send pressable** is reported beside the ticket's stages, with no target. It is the time from opening the
Member's Conversation until Send was pressed (the box hydrated and Send enabled), because the pinned run showed it is
where a Member waits. Since #3104 it is two stages: **Open to Send ready (the page)**, when the page itself let the
Member send (the message box hydrated and writable, Send's handler in place, seen by the in-page probe every 10 ms), and
**Open to Send pressed (the script, its setup waits included)**, the old measure, which also holds the workload's own
waits (the Agent details awaited, the box filled). The first is stamped by the page as it comes and read after the
press, so watching for it never delays the press. The reports below name the second "Open to Send pressable".

## How a level is judged (#3104)

The report used to judge each stage on the Team chat's and the private Conversation's samples pooled, and to pass a level
whose Engine read had failed. Two counterexamples, replayed offline, showed both were wrong:

- **A fast Team chat hid a slow private Conversation.** 20 Team chat opens at 200 ms, 18 private opens at 300 ms and two
  at 1,500 ms: pooled, the nearest-rank p95 of the 40 is the 38th, 300 ms, a pass; the private Conversation's own p95 is
  1,500 ms, a miss of its 1 s target.
- **An unavailable Engine observation passed as proof of storage.** Every sample passing, the browser saw the exchange,
  the Engine's read failed: the level passed. A read that answered with none of the expected messages did fail, rightly.

Now (`tests/member-load/measure.mjs`, `tests/member-load/delivery.mjs`):

- **Each journey is judged on its own samples.** The Team chat's open (first byte, first visible real messages) and the
  private Conversation (its open, the Agent details, the send, the Turn and the reply) each have a count, p50, p95,
  failures, timeouts and a verdict per stage, at each level. Each target and the samples asked apply to each journey, not
  to their sum; the Team chat is never asked the private Conversation's stages. The thresholds are as strict as before
  (p95 under the target), and no target is set for the Turn's start, the model's time or the two waits before the send.
  Cold and warm, held-back (recovery) and replayed samples are counted per journey; the engine (fake or pinned) is in the
  report's environment.
- **A verdict is pass, fail or inconclusive.** A verified miss fails a level: a p95 at or over its target, a sample that
  failed or timed out, or a message lost, duplicated, misrouted or out of order, even beside missing evidence. Missing
  evidence leaves it inconclusive with the reason: fewer measured samples than asked in a journey (insufficient coverage),
  a stop, a required view or Engine read not had. Only complete and correct evidence with every target met passes.
- **The reports agree.** The written report, its `.json`, the first condition unmet (the first failing one, else the first
  inconclusive one), the highest level that passed with every level below it, and the comparison with a baseline are all
  read from the same verdicts. An inconclusive level certifies neither itself nor a level above it.
- **Older reports are replayed, never upgraded.** `node scripts/member-load.mjs --replay <report.json>` judges a report
  again journey by journey from the samples it kept, running nothing. A report written before #3104 recorded no view by
  view delivery evidence, so its delivery is not verified and its levels are marked not comparable; a comparison with one
  as `--baseline` says so above its table, and a report replayed already stays not comparable. What its check called lost
  is a note, since that check kept a page that never finished its read as an empty one; a row it saw drawn twice,
  misrouted or out of order still fails its level.

`tests/member-load.test.mjs` holds both counterexamples, failing before this change, with the slow journey swapped, the
samples' order varied, short sample counts, a held-back recovery read and missing against observed-empty views, a
passing control, and the whole path from the workload's evidence to the written report.

### The archived reports, replayed

`node scripts/member-load.mjs --replay docs/measurements/member-load/<name>.json`:

| Report | Level | Team chat | Private Conversation | Delivery | Level verdict | First condition unmet |
| --- | --- | --- | --- | --- | --- | --- |
| `fake-baseline` | 1 | pass | pass | not verified | inconclusive | 1 Member, delivery not verified |
| `fake-baseline` | 3 | pass | fail (first visible real messages, p95 1534 ms) | not verified | fail | |
| `pinned-baseline` | 1 | inconclusive (6 measured of 20) | inconclusive (5 or 6 measured of 20) | not verified | inconclusive | 1 Member, stopped: ran 1003 s |
| `pinned-three` | 1 | pass | fail (first visible real messages, p95 1055 ms) | not verified | fail | 1 Member, Private Conversation, First visible real messages |
| `pinned-three` | 3 | pass | fail (first visible real messages, p95 2051 ms) | not verified | fail | |

- **Timing alone flips no verdict.** At 1 and 3 Members the archived fake run's journeys judge as its pooled stages did:
  1 Member within every target, 3 Members missing first visible real messages, now named as the private Conversation's.
  The private p95 (1534 ms) differs by one sample's rank from the pooled one (1533 ms); the Team chat's is 339 ms.
- **Limits.** These reports kept no view by view record of their delivery check, so no level of theirs can pass here; a
  level they failed on timing still fails. Their samples have no page readiness (Open to Send ready), so it is
  unavailable for them, which stops nothing. Their `ready` samples are the scripted press they always were.

### A bounded rerun at 1, then 3 Members

To measure after the latency work (#3028) and compare with these reports, on the browser suite's own lane, with synthetic
data and controlled local responses only (the lane's fake Engine, or the pinned image answering from the stack's local
fake model on a network with no route out): no paid call, no production load, no wall-clock gate on shared CI.

```sh
npm run cloud:down && bash scripts/local-db.sh
node scripts/member-load.mjs --engine fake   --levels 1,3 --samples 20 --baseline docs/measurements/member-load/fake-baseline.json
node scripts/member-load.mjs --engine pinned --levels 1,3 --samples 20 --baseline docs/measurements/member-load/pinned-three.json
```

- **Coverage.** `--samples 20` asks at least 20 valid measured samples of each journey's judged stages at each level:
  one Member runs 21 rounds (20 measured and the delayed-read recovery round), three run 8, each round opening the Team
  chat and the private Conversation once per Member. A journey short of 20 says so (`N measured of the 20 asked`) and its
  level is inconclusive, never passed.
- **Overlap.** At 3 Members each round sends three private Turns at once beside the Team chat's busy Turn; the report
  notes the most Agent Turns active at once.
- **Safety stops.** As before: more errors than `--max-errors`, the load average past twice the cores (or `--max-load`),
  under 10% memory free, or a level past `--level-seconds`; a stop leaves the level inconclusive with its reason, and the
  next level is not started after pressure.
- **What it does not decide.** The post-fix performance and the rollout are assessed on that run, separately; this
  reporting change does not wait for them.

## The fake Engine: levels 1 and 3, 20 samples

2026-12-12, this branch's build (`9678cfc` with this pull request's changes), 4 cores, 16 GB, Node 22. Model hold
1500 ms. The guard was at the defaults (3 errors, load average 8). Every round of both levels ran.

| Stage | 1 Member p50 | 1 Member p95 | 3 Members p50 | 3 Members p95 | Target (p95) | Verdict at 1 / 3 |
| --- | --- | --- | --- | --- | --- | --- |
| First byte | 131 ms | 167 ms | 220 ms | 340 ms | < 1000 ms | pass / pass |
| First visible real messages | 195 ms | 690 ms | 346 ms | 1533 ms | < 1000 ms | pass / **fail** |
| Agent details | 225 ms | 270 ms | 422 ms | 742 ms | < 1000 ms | pass / pass |
| Open to Send pressable | 898 ms | 1035 ms | 1766 ms | 2069 ms | none set | reported |
| Send to own message drawn | 27 ms | 40 ms | 46 ms | 87 ms | < 200 ms | pass / pass |
| Send to actual Turn start | 157 ms | 183 ms | 225 ms | 301 ms | none set | reported |
| Model time | 1501 ms | 1524 ms | 1500 ms | 1502 ms | none set | reported |
| Turn end to reply drawn | 90 ms | 146 ms | 148 ms | 212 ms | < 1000 ms | pass / pass |

- **Samples.** 1 Member: 42 opens (Team chat and private), 21 Turns, 20 judged Turn starts and reply draws (the recovery
  round's are held apart). 3 Members: 48 opens, 24 Turns, 23 judged. Nothing failed, timed out or was unavailable.
- **Delivery.** Every message and reply drawn once, to its readers only, in order, the delayed read recovered.
- **Resources.** Load average at most 4.61 and then 7.73 on 4 cores. Memory free at least 79% and then 72%. The app
  server at most 423 MiB and then 621 MiB. Three private Turns ran at once beside the Team chat's busy Turn.
- **Where the 3-Member miss is.** It is in the private Conversation's read, cold and warm alike: p95 1614 ms cold and
  1406 ms warm, against 332 ms and 346 ms for the Team chat. The first byte (p95 349 ms) and the details (816 ms) stay
  under target.

## The pinned Engine

### Level 1, 20 samples asked

**Stopped:** the level ran 1003 s, past the 900 s allowed, after 6 of its 21 rounds. No level passed.

| Stage | Measured | p50 | p95 | Target (p95) | Verdict |
| --- | --- | --- | --- | --- | --- |
| First byte | 12 | 154 ms | 247 ms | < 1000 ms | pass |
| First visible real messages | 12 | 266 ms | 950 ms | < 1000 ms | pass |
| Agent details | 6 | 201 ms | 325 ms | < 1000 ms | pass |
| Open to Send pressable | 6 | 100284 ms | 114320 ms | none set | reported |
| Send to own message drawn | 6 | 27 ms | 51 ms | < 200 ms | pass |
| Send to actual Turn start | 5 | 682 ms | 785 ms | none set | reported |
| Model time | 6 | 1501 ms | 1502 ms | none set | reported |
| Turn end to reply drawn | 5 | 158 ms | 219 ms | < 1000 ms | pass |

- **Delivery.** Every message and reply drawn once, to its readers only, in order. The Engine's stored sessions agreed.
- **Resources.** Load average at most 5.21 on 4 cores, memory free at least 79%, the app server at most 277 MiB, the
  Engine at most 37.6% CPU and about 618 MiB.
- **Send to actual Turn start.** On the pinned Engine it is about 4 times the fake's (682 ms against 157 ms at p50). It
  is reported, never judged: no provider target is invented.
- **Why a round takes about 2 minutes.** The Turn takes 1.5 s and every page answers in about 120 ms (the app's
  `chat_opened` lines). But the page keeps several long requests open: the shelf's 20 s long-poll
  (`/api/conversation-shelf`, which the pinned Engine holds and the fake does not), and the Team chat's and the
  Conversation's live streams. Over plain HTTP/1.1, the browser's 6 connections to the app fill. The requests after
  them, the code that hydrates the box among them, wait 20 to 90 s for one to free. Filed as a finding of the
  Conversation in #3028.

### Levels 1 and 3, 3 samples (a short run, so three Members on the pinned Engine are measured)

Every round ran. Each level is judged against the 3 samples asked, so read it as a first look, not a baseline:
`pinned-three.md` beside this file.

| Stage | 1 Member p50 | 1 Member p95 | 3 Members p50 | 3 Members p95 | Target (p95) | Verdict at 1 / 3 |
| --- | --- | --- | --- | --- | --- | --- |
| First byte | 144 ms | 237 ms | 260 ms | 362 ms | < 1000 ms | pass / pass |
| First visible real messages | 261 ms | 1055 ms | 629 ms | 2051 ms | < 1000 ms | **fail** / **fail** |
| Agent details | 163 ms | 278 ms | 347 ms | 612 ms | < 1000 ms | pass / pass |
| Open to Send pressable | 98256 ms | 108304 ms | 121882 ms | 170439 ms | none set | reported |
| Send to own message drawn | 22 ms | 27 ms | 28 ms | 47 ms | < 200 ms | pass / pass |
| Send to actual Turn start | 596 ms | 653 ms | 721 ms | 882 ms | none set | reported |
| Model time | 1501 ms | 1503 ms | 1501 ms | 1502 ms | none set | reported |
| Turn end to reply drawn | 148 ms | 149 ms | 255 ms | 347 ms | < 1000 ms | pass / pass |

- **The first unmet target** is First visible real messages, from the private Conversation's cold read (1055 ms with 1
  Member, 2051 ms with 3). The same miss as the fake Engine's at 3 Members.
- **Turns at once.** Two private Turns ran at once beside the Team chat's busy Turn.
- **Delivery.** Every message and reply drawn once, to its readers only, in order, the Engine's stored sessions
  agreeing.
- **Resources.** Load average at most 3.64 on 4 cores, the Engine at most 77.2% CPU and about 645 MiB.

## After #3028: Open to Send on the pinned Engine

2026-12-13, build `1e10202` (#3028's branch with the shelf's fix), the pinned Engine, `--levels 1 --samples 10`. The
shelf now answers at once and is read again when the Conversation's live read says it changed, so the page holds no
20 s long-poll beside its two live streams. Every round ran and the level passed. Report:
`member-load/pinned-shelf`.

| Stage | Before (`pinned-baseline`) p50 / p95 | After (`pinned-shelf`) p50 / p95 |
| --- | --- | --- |
| Open to Send pressable | 100284 ms / 114320 ms | 1019 ms / 1100 ms |
| First visible real messages | 266 ms / 950 ms | 321 ms / 773 ms |
| Agent details | 201 ms / 325 ms | 262 ms / 303 ms |
| Send to actual Turn start | 682 ms / 785 ms | 601 ms / 664 ms |
| Turn end to reply drawn | 158 ms / 219 ms | 132 ms / 149 ms |

Load average at most 4.68 on 4 cores; the Engine at most 65.1% CPU.

Run again on the branch's final build (`d8dba55`, with the first page read on the server, report
`member-load/pinned-3028`), the level passed again: Open to Send pressable p50 1054 ms / p95 1322 ms, First visible
real messages p95 380 ms (950 ms in `pinned-baseline`), Agent details p95 344 ms. Load average at most 4.83; the Engine
at most 81.0% CPU.

## After #3028: a private Conversation's first messages at 1 and 3 Members

2026-12-13, build `9470e6e` (#3028's branch on `main`), the fake Engine, `--levels 1,3 --samples 20 --baseline
docs/measurements/member-load/fake-baseline.json` (from the repository's root). Both levels passed; first target unmet: none. Report: `member-load/fake-3028`.

**Where the wait was.** A run before the fix, with the page's read timed apart (resource timings of
`intent=read`, 10 samples a level), split each private open's first visible real messages into three waits:

| Members | Wait before the read starts | The read | Read to messages drawn |
| --- | --- | --- | --- |
| 1 | 430 to 760 ms | 80 to 200 ms | 30 to 90 ms |
| 3 | 987 to 1848 ms | 100 to 420 ms | 36 to 350 ms |

The wait before the read dominated: the page asked for its messages only once its code had loaded and hydrated
(the document itself was complete after about 280 to 420 ms at 1 Member). The Team chat, whose page reads the Engine on the
server, had no such wait. A cold open also asked a second read about 100 ms after the first, from the sidebar poll's first
look at the Conversation; it is kept, as it is what keeps an open page fresh.

**The fix.** A private Conversation's page now reads its newest messages on the server while it renders
(`lib/conversation-messages/first.ts`) and hands them to the transcript, which draws them as soon as it hydrates; the
browser's own read is no longer on the way to the first messages.

**Private opens only, from the raw samples** (the report's table pools them with the Team chat's):

| Members | Before (this branch before the fix, same host, 20 samples) p95 | After p95 | After, cold / warm p95 |
| --- | --- | --- | --- |
| 1 | 769 ms (cold 809, warm 749) | 298 ms (21 opens) | 319 ms / 270 ms |
| 3 | 1877 ms (cold 1879, warm 1497) | 719 ms (24 opens) | 752 ms / 650 ms |

Pooled with the Team chat, First visible real messages p95 is 295 ms at 1 Member and 650 ms at 3 Members (1533 ms in
`fake-baseline`). Agent details stayed under target at 3 Members (p95 993 ms against 742 ms before) and is watched:
the page's server read now runs beside it. The load average reached 8.20 on 4 cores at 3 Members, at the guard's
limit, which is the sandbox's, not the app's.

## A delayed or missing event fails the right measure

`tests/member-load.spec.ts`'s second test runs on the fake Engine with 1 Member and 2 samples, once for each fault
(`--fault` on the command):

| Fault | What it does | The measure that fails | The measures that stay clean |
| --- | --- | --- | --- |
| `delay-end:1500` | holds the live read's end line 1.5 s in the page | Turn end to reply drawn: 1576 and 1580 ms, fail | the Turn's start (165 and 180 ms), delivery |
| `drop-start` | removes the Turn's first live line in the page | Send to actual Turn start: 2 failed, p50 and p95 unavailable (never 0), fail | Turn end to reply drawn (91 and 96 ms), delivery |
| `delay-read:1500` | holds the Conversation's message read 1.5 s | First visible real messages: the cold open 2188 ms, fail. Turn end to reply drawn fails too (1557 and 1584 ms): the reply's final row comes from that read | the Turn's start (236 and 252 ms), delivery |

Each time is at least the delay put in, never a time under a limit, so nothing in it is a timing gate on shared CI.

## Repeating it and comparing

Run the same command with `--baseline <an earlier report's .json>`. The report then ends with a table of each level's
and stage's p95, before and after, a stage missing on one side shown as unavailable, never 0. For example, a second
fake run against the baseline above:

```text
## Compared with docs/measurements/member-load/fake-baseline.json

| Members | Stage | p95 before | p95 after | Change |
| --- | --- | --- | --- | --- |
| 1 | First byte | 167 ms (pass) | 200 ms (pass) | +33 ms |
| 1 | First visible real messages | 690 ms (pass) | 717 ms (pass) | +27 ms |
| 1 | Open to Send pressable | 1035 ms (reported) | 1024 ms (reported) | -11 ms |
| 3 | First visible real messages | 1533 ms (fail) | 1802 ms (fail) | +269 ms |
| 3 | Agent details | 742 ms (pass) | 956 ms (pass) | +214 ms |
| … | (every stage of every level) | | | |
```

The swing between two runs of the same build on the same host is itself in this table: up to +269 ms at 3 Members on a
4-core sandbox. Compare runs of the same host, and read a change smaller than that swing as no change.

The reports above are kept beside this file, every sample in their `.json`: `member-load/fake-baseline`,
`member-load/pinned-baseline` and `member-load/pinned-three`; after #3028, `member-load/pinned-shelf`, `member-load/pinned-3028` and `member-load/fake-3028`. Pass one as `--baseline` to compare after a change. A run
on another host is compared with a baseline of its own, not with these numbers.
