# Simultaneous Members opening Conversations and starting Agent Turns

- date: 2026-12-12T20:51:31.197Z
- version: 9678cfc with uncommitted changes
- engine: the pinned Engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002, unmodified, with this release's managed configuration and gtmworks's plugin
- model: the stack's local fake model provider (docs/engine-probes/engine-stack/fake-model.mjs) holds each answer the DELAY the message asks
- app: the lane's production build (scripts/web.sh production), its own local Supabase stack, synthetic seed only
- host: 4 cores, 16 GB, linux, Node v22.23.5
- ramp: 1, 3 Members at once; 3 measured samples asked per stage and level; model hold 1500 ms
- fault: none
- guard: stops past 3 errors, a load average past 8 (twice the cores), under 10% memory free, or 900 s a level
- agents: 2 (Lead, the main Agent, and Mona), each on a profile of its own; each Member's Conversation with one of them in turn
- shared: Lead's Team chat, every Member a reader, busy with a Turn held running the whole run

Highest level that passed: **none**
First target unmet: **1 Member, First visible real messages**: p95 1055 ms is not under 1000 ms

## 1 Member at once: not passed

| Stage | Samples | Measured | p50 | p95 | Target (p95) | Failed | Timed out | Unavailable | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| First byte | 8 | 8 | 144 ms | 237 ms | < 1000 ms | 0 | 0 | 0 | pass |
| First visible real messages | 8 | 8 | 261 ms | 1055 ms | < 1000 ms | 0 | 0 | 0 | fail |
| Agent details | 4 | 4 | 163 ms | 278 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Open to Send pressable | 4 | 4 | 98256 ms | 108304 ms | none set | 0 | 0 | 0 | reported |
| Send to own message drawn | 4 | 4 | 22 ms | 27 ms | < 200 ms | 0 | 0 | 0 | pass |
| Send to actual Turn start | 3 | 3 | 596 ms | 653 ms | none set | 0 | 0 | 0 | reported |
| Model time | 4 | 4 | 1501 ms | 1503 ms | none set | 0 | 0 | 0 | reported |
| Turn end to reply drawn | 3 | 3 | 148 ms | 149 ms | < 1000 ms | 0 | 0 | 0 | pass |

- samples: 12 cold, 28 warm; 38 live, 2 replayed; 2 held back on purpose; 0 failed, 0 timed out, 0 unavailable
- delivery: every message and reply drawn once, to its readers only, in order
- resources: load average at most 3.64 on 4 cores, memory free at least 79%, app server memory at most 314 MiB, Engine CPU at most 39.7%, Engine memory last 642.5MiB
- most Agent Turns of private Conversations active at once: 1, beside the Team chat's own busy Turn
- 4 of 4 rounds of 1 Member at once run, the first the delayed-read recovery check
- Team chat opens, cold: first byte p95 237 ms (2), first real messages p95 261 ms (2)
- Team chat opens, warm: first byte p95 189 ms (2), first real messages p95 209 ms (2)
- private opens, cold: first byte p95 164 ms (2), first real messages p95 1055 ms (2), Agent details p95 278 ms (2)
- private opens, warm: first byte p95 132 ms (2), first real messages p95 539 ms (2), Agent details p95 163 ms (2)
- not passed: First visible real messages: p95 1055 ms is not under 1000 ms

## 3 Members at once: not passed

| Stage | Samples | Measured | p50 | p95 | Target (p95) | Failed | Timed out | Unavailable | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| First byte | 12 | 12 | 260 ms | 362 ms | < 1000 ms | 0 | 0 | 0 | pass |
| First visible real messages | 12 | 12 | 629 ms | 2051 ms | < 1000 ms | 0 | 0 | 0 | fail |
| Agent details | 6 | 6 | 347 ms | 612 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Open to Send pressable | 6 | 6 | 121882 ms | 170439 ms | none set | 0 | 0 | 0 | reported |
| Send to own message drawn | 6 | 6 | 28 ms | 47 ms | < 200 ms | 0 | 0 | 0 | pass |
| Send to actual Turn start | 5 | 5 | 721 ms | 882 ms | none set | 0 | 0 | 0 | reported |
| Model time | 6 | 6 | 1501 ms | 1502 ms | none set | 0 | 0 | 0 | reported |
| Turn end to reply drawn | 5 | 5 | 255 ms | 347 ms | < 1000 ms | 0 | 0 | 0 | pass |

- samples: 18 cold, 42 warm; 58 live, 2 replayed; 2 held back on purpose; 0 failed, 0 timed out, 0 unavailable
- delivery: every message and reply drawn once, to its readers only, in order
- resources: load average at most 2.51 on 4 cores, memory free at least 79%, app server memory at most 240 MiB, Engine CPU at most 77.2%, Engine memory last 644.7MiB
- most Agent Turns of private Conversations active at once: 2, beside the Team chat's own busy Turn
- 2 of 2 rounds of 3 Members at once run, the first the delayed-read recovery check
- Team chat opens, cold: first byte p95 362 ms (3), first real messages p95 629 ms (3)
- Team chat opens, warm: first byte p95 326 ms (3), first real messages p95 428 ms (3)
- private opens, cold: first byte p95 239 ms (3), first real messages p95 2051 ms (3), Agent details p95 435 ms (3)
- private opens, warm: first byte p95 260 ms (3), first real messages p95 1434 ms (3), Agent details p95 612 ms (3)
- not passed: First visible real messages: p95 2051 ms is not under 1000 ms
