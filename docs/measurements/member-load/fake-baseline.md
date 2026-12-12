# Simultaneous Members opening Conversations and starting Agent Turns

- date: 2026-12-12T20:08:05.424Z
- version: 9678cfc with uncommitted changes
- engine: the lane's fake Hermes (tests/fake-hermes.mjs): a deterministic simulation, never capacity
- model: the fake Engine holds each Turn's model call for the chosen time, then lets it go
- app: the lane's production build (scripts/web.sh production), its own local Supabase stack, synthetic seed only
- host: 4 cores, 16 GB, linux, Node v22.23.5
- ramp: 1, 3 Members at once; 20 measured samples asked per stage and level; model hold 1500 ms
- fault: none
- guard: stops past 3 errors, a load average past 8 (twice the cores), under 10% memory free, or 900 s a level
- agents: 2 (Lead, the main Agent, and Mona), each on a profile of its own; each Member's Conversation with one of them in turn
- shared: Lead's Team chat, every Member a reader, busy with a Turn held running the whole run

Highest level that passed: **1 Member**
First target unmet: **3 Members, First visible real messages**: p95 1533 ms is not under 1000 ms

## 1 Member at once: passed

| Stage | Samples | Measured | p50 | p95 | Target (p95) | Failed | Timed out | Unavailable | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| First byte | 42 | 42 | 131 ms | 167 ms | < 1000 ms | 0 | 0 | 0 | pass |
| First visible real messages | 42 | 42 | 195 ms | 690 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Agent details | 21 | 21 | 225 ms | 270 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Open to Send pressable | 21 | 21 | 898 ms | 1035 ms | none set | 0 | 0 | 0 | reported |
| Send to own message drawn | 21 | 21 | 27 ms | 40 ms | < 200 ms | 0 | 0 | 0 | pass |
| Send to actual Turn start | 20 | 20 | 157 ms | 183 ms | none set | 0 | 0 | 0 | reported |
| Model time | 21 | 21 | 1501 ms | 1524 ms | none set | 0 | 0 | 0 | reported |
| Turn end to reply drawn | 20 | 20 | 90 ms | 146 ms | < 1000 ms | 0 | 0 | 0 | pass |

- samples: 66 cold, 144 warm; 208 live, 2 replayed; 2 held back on purpose; 0 failed, 0 timed out, 0 unavailable
- delivery: every message and reply drawn once, to its readers only, in order
- resources: load average at most 4.61 on 4 cores, memory free at least 79%, app server memory at most 423 MiB
- most Agent Turns of private Conversations active at once: 1, beside the Team chat's own busy Turn
- 21 of 21 rounds of 1 Member at once run, the first the delayed-read recovery check
- Team chat opens, cold: first byte p95 148 ms (11), first real messages p95 195 ms (11)
- Team chat opens, warm: first byte p95 149 ms (10), first real messages p95 192 ms (10)
- private opens, cold: first byte p95 251 ms (11), first real messages p95 790 ms (11), Agent details p95 372 ms (11)
- private opens, warm: first byte p95 167 ms (10), first real messages p95 614 ms (10), Agent details p95 270 ms (10)

## 3 Members at once: not passed

| Stage | Samples | Measured | p50 | p95 | Target (p95) | Failed | Timed out | Unavailable | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| First byte | 48 | 48 | 220 ms | 340 ms | < 1000 ms | 0 | 0 | 0 | pass |
| First visible real messages | 48 | 48 | 346 ms | 1533 ms | < 1000 ms | 0 | 0 | 0 | fail |
| Agent details | 24 | 24 | 422 ms | 742 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Open to Send pressable | 24 | 24 | 1766 ms | 2069 ms | none set | 0 | 0 | 0 | reported |
| Send to own message drawn | 24 | 24 | 46 ms | 87 ms | < 200 ms | 0 | 0 | 0 | pass |
| Send to actual Turn start | 23 | 23 | 225 ms | 301 ms | none set | 0 | 0 | 0 | reported |
| Model time | 24 | 24 | 1500 ms | 1502 ms | none set | 0 | 0 | 0 | reported |
| Turn end to reply drawn | 23 | 23 | 148 ms | 212 ms | < 1000 ms | 0 | 0 | 0 | pass |

- samples: 72 cold, 168 warm; 238 live, 2 replayed; 2 held back on purpose; 0 failed, 0 timed out, 0 unavailable
- delivery: every message and reply drawn once, to its readers only, in order
- resources: load average at most 7.73 on 4 cores, memory free at least 72%, app server memory at most 621 MiB
- most Agent Turns of private Conversations active at once: 3, beside the Team chat's own busy Turn
- 8 of 8 rounds of 3 Members at once run, the first the delayed-read recovery check
- Team chat opens, cold: first byte p95 274 ms (12), first real messages p95 332 ms (12)
- Team chat opens, warm: first byte p95 291 ms (12), first real messages p95 346 ms (12)
- private opens, cold: first byte p95 349 ms (12), first real messages p95 1614 ms (12), Agent details p95 816 ms (12)
- private opens, warm: first byte p95 396 ms (12), first real messages p95 1406 ms (12), Agent details p95 642 ms (12)
- not passed: First visible real messages: p95 1533 ms is not under 1000 ms
