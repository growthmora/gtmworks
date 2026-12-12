# Simultaneous Members opening Conversations and starting Agent Turns

- date: 2026-12-12T20:27:30.835Z
- version: 9678cfc with uncommitted changes
- engine: the pinned Engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002, unmodified, with this release's managed configuration and gtmworks's plugin
- model: the stack's local fake model provider (docs/engine-probes/engine-stack/fake-model.mjs) holds each answer the DELAY the message asks
- app: the lane's production build (scripts/web.sh production), its own local Supabase stack, synthetic seed only
- host: 4 cores, 16 GB, linux, Node v22.23.5
- ramp: 1, 3 Members at once; 20 measured samples asked per stage and level; model hold 1500 ms
- fault: none
- guard: stops past 3 errors, a load average past 8 (twice the cores), under 10% memory free, or 900 s a level
- agents: 2 (Lead, the main Agent, and Mona), each on a profile of its own; each Member's Conversation with one of them in turn
- shared: Lead's Team chat, every Member a reader, busy with a Turn held running the whole run

Highest level that passed: **none**
First target unmet: **1 Member, The workload**: stopped: ran 1003 s, past the 900 s allowed

## 1 Member at once: not passed

| Stage | Samples | Measured | p50 | p95 | Target (p95) | Failed | Timed out | Unavailable | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| First byte | 12 | 12 | 154 ms | 247 ms | < 1000 ms | 0 | 0 | 0 | pass |
| First visible real messages | 12 | 12 | 266 ms | 950 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Agent details | 6 | 6 | 201 ms | 325 ms | < 1000 ms | 0 | 0 | 0 | pass |
| Open to Send pressable | 6 | 6 | 100284 ms | 114320 ms | none set | 0 | 0 | 0 | reported |
| Send to own message drawn | 6 | 6 | 27 ms | 51 ms | < 200 ms | 0 | 0 | 0 | pass |
| Send to actual Turn start | 5 | 5 | 682 ms | 785 ms | none set | 0 | 0 | 0 | reported |
| Model time | 6 | 6 | 1501 ms | 1502 ms | none set | 0 | 0 | 0 | reported |
| Turn end to reply drawn | 5 | 5 | 158 ms | 219 ms | < 1000 ms | 0 | 0 | 0 | pass |

- samples: 18 cold, 42 warm; 58 live, 2 replayed; 2 held back on purpose; 0 failed, 0 timed out, 0 unavailable
- delivery: every message and reply drawn once, to its readers only, in order
- resources: load average at most 5.21 on 4 cores, memory free at least 79%, app server memory at most 277 MiB, Engine CPU at most 37.6%, Engine memory last 618.3MiB
- most Agent Turns of private Conversations active at once: 1, beside the Team chat's own busy Turn
- 6 of 21 rounds of 1 Member at once run, the first the delayed-read recovery check
- Team chat opens, cold: first byte p95 182 ms (3), first real messages p95 247 ms (3)
- Team chat opens, warm: first byte p95 247 ms (3), first real messages p95 266 ms (3)
- private opens, cold: first byte p95 211 ms (3), first real messages p95 950 ms (3), Agent details p95 325 ms (3)
- private opens, warm: first byte p95 195 ms (3), first real messages p95 839 ms (3), Agent details p95 256 ms (3)
- stopped: ran 1003 s, past the 900 s allowed
- not passed: The workload: stopped: ran 1003 s, past the 900 s allowed
