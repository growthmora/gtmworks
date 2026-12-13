# Simultaneous Members opening Conversations and starting Agent Turns

- date: 2026-12-13T03:04:35.629Z
- version: d8dba55
- engine: the pinned Engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002, unmodified, with this release's managed configuration and gtmworks's plugin
- model: the stack's local fake model provider (docs/engine-probes/engine-stack/fake-model.mjs) holds each answer the DELAY the message asks
- app: the lane's production build (scripts/web.sh production), its own local Supabase stack, synthetic seed only
- host: 4 cores, 16 GB, linux, Node v22.23.5
- ramp: 1 Members at once; 10 measured samples asked per stage and level; model hold 1500 ms
- fault: none
- guard: stops past 3 errors, a load average past 8 (twice the cores), under 10% memory free, or 900 s a level
- agents: 2 (Lead, the main Agent, and Mona), each on a profile of its own; each Member's Conversation with one of them in turn
- shared: Lead's Team chat, every Member a reader, busy with a Turn held running the whole run

Highest level that passed: **1 Member**
First target unmet: **none**

## 1 Member at once: passed

| Stage | Samples | Measured | p50 | p95 | Target (p95) | Failed | Timed out | Unavailable | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| First byte | 22 | 22 | 243 ms | 306 ms | < 1000 ms | 0 | 0 | 0 | pass |
| First visible real messages | 22 | 22 | 298 ms | 380 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Agent details | 11 | 11 | 301 ms | 344 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Open to Send pressable | 11 | 11 | 1054 ms | 1322 ms | none set | 0 | 0 | 0 | reported |
| Send to own message drawn | 11 | 11 | 43 ms | 56 ms | < 200 ms | 0 | 0 | 0 | pass |
| Send to actual Turn start | 10 | 10 | 745 ms | 1107 ms | none set | 0 | 0 | 0 | reported |
| Model time | 11 | 11 | 1501 ms | 1503 ms | none set | 0 | 0 | 0 | reported |
| Turn end to reply drawn | 10 | 10 | 121 ms | 147 ms | < 1000 ms | 0 | 0 | 0 | pass |

- samples: 36 cold, 74 warm; 108 live, 2 replayed; 2 held back on purpose; 0 failed, 0 timed out, 0 unavailable
- delivery: every message and reply drawn once, to its readers only, in order
- resources: load average at most 4.83 on 4 cores, memory free at least 79%, app server memory at most 292 MiB, Engine CPU at most 81.0%, Engine memory last 634.6MiB
- most Agent Turns of private Conversations active at once: 1, beside the Team chat's own busy Turn
- 11 of 11 rounds of 1 Member at once run, the first the delayed-read recovery check
- Team chat opens, cold: first byte p95 305 ms (6), first real messages p95 335 ms (6)
- Team chat opens, warm: first byte p95 366 ms (5), first real messages p95 396 ms (5)
- private opens, cold: first byte p95 255 ms (6), first real messages p95 380 ms (6), Agent details p95 344 ms (6)
- private opens, warm: first byte p95 247 ms (5), first real messages p95 315 ms (5), Agent details p95 342 ms (5)

## Compared with docs/measurements/member-load/pinned-baseline.json

| Members | Stage | p95 before | p95 after | Change |
| --- | --- | --- | --- | --- |
| 1 | First byte | 247 ms (pass) | 306 ms (pass) | +59 ms |
| 1 | First visible real messages | 950 ms (pass) | 380 ms (pass) | -570 ms |
| 1 | Agent details | 325 ms (pass) | 344 ms (pass) | +19 ms |
| 1 | Open to Send pressable | 114320 ms (reported) | 1322 ms (reported) | -112998 ms |
| 1 | Send to own message drawn | 51 ms (pass) | 56 ms (pass) | +5 ms |
| 1 | Send to actual Turn start | 785 ms (reported) | 1107 ms (reported) | +322 ms |
| 1 | Model time | 1502 ms (reported) | 1503 ms (reported) | +1 ms |
| 1 | Turn end to reply drawn | 219 ms (pass) | 147 ms (pass) | -72 ms |
