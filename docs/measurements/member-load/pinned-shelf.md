# Simultaneous Members opening Conversations and starting Agent Turns

- date: 2026-12-13T00:41:18.864Z
- version: 1e10202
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
| First byte | 22 | 22 | 179 ms | 279 ms | < 1000 ms | 0 | 0 | 0 | pass |
| First visible real messages | 22 | 22 | 321 ms | 773 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Agent details | 11 | 11 | 262 ms | 303 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Open to Send pressable | 11 | 11 | 1019 ms | 1100 ms | none set | 0 | 0 | 0 | reported |
| Send to own message drawn | 11 | 11 | 24 ms | 37 ms | < 200 ms | 0 | 0 | 0 | pass |
| Send to actual Turn start | 10 | 10 | 601 ms | 664 ms | none set | 0 | 0 | 0 | reported |
| Model time | 11 | 11 | 1501 ms | 1502 ms | none set | 0 | 0 | 0 | reported |
| Turn end to reply drawn | 10 | 10 | 132 ms | 149 ms | < 1000 ms | 0 | 0 | 0 | pass |

- samples: 36 cold, 74 warm; 108 live, 2 replayed; 2 held back on purpose; 0 failed, 0 timed out, 0 unavailable
- delivery: every message and reply drawn once, to its readers only, in order
- resources: load average at most 4.68 on 4 cores, memory free at least 78%, app server memory at most 344 MiB, Engine CPU at most 65.1%, Engine memory last 625.9MiB
- most Agent Turns of private Conversations active at once: 1, beside the Team chat's own busy Turn
- 11 of 11 rounds of 1 Member at once run, the first the delayed-read recovery check
- Team chat opens, cold: first byte p95 279 ms (6), first real messages p95 321 ms (6)
- Team chat opens, warm: first byte p95 283 ms (5), first real messages p95 306 ms (5)
- private opens, cold: first byte p95 217 ms (6), first real messages p95 800 ms (6), Agent details p95 282 ms (6)
- private opens, warm: first byte p95 197 ms (5), first real messages p95 632 ms (5), Agent details p95 303 ms (5)
