# Why did a Conversation's first page of messages wait seconds when two reads overlapped a page open? (#3078)

**The Engine's whole profile list, asked before every first page.** The read asked `GET /api/profiles` (every profile the
Engine holds: each one's config, meta, gateway and multiplexer, v0.23.0 `hermes_cli/profiles.py` `list_profiles`) and
only then the session's page, to tell an Agent whose profile is gone (#1058). The list's failure was ignored, so it
changed nothing a read drew, but its wait was every read's. Asked only when the session read finds nothing (the Engine
answers a session of a profile it lost as not found, `web_server_cron.py` `_cron_profile_home`), the newest messages
were visible in 92 ms at p95 where they took 2,473 ms, with no read dropped or timed out.

Measured on 2026-12-12 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, through the Engine's own HTTP routes only.

Run it again with `sh docs/engine-probes/overlapping-reads/run.sh` (about 25 minutes with the settings below, most of it
the seed). It stands up the throwaway Engine of `docs/engine-probes/engine-stack/`, runs `overlapping-reads/probe.mjs`,
prints the table and removes everything it made. It exits non-zero when a read in the current order does not land, or
the newest messages are not visible within 1 s at p95. It is a check on an isolated machine, never a step of shared CI.

## How it was measured

- **The host**: 4 cores, the cloud VM of this session, with a busy loop on every core while both orders were timed
  (`PROBE_LOAD=1`), as on a loaded server. Not a production install, and no production percentile.
- **The seed**: 121 profiles, as on an install of many Companies and Agents (`PROBE_PROFILES=120` and the Conversations'
  own), and 24 independent Conversations, each its own session of 8 turns stored by real Runs against the fake model
  (`PROBE_TURNS=8`). Six Runs went on in sessions of their own the whole time (`PROBE_BUSY=6`): the team at work.
- **The code**: gtmworks's own driver, not copies of its calls: `lib/engine/sessions.mjs` `readSessionMessages` (with its
  Turn-boundary reads), `lib/engine/agents.mjs` `listProfiles` and the transport's call limit and slow-listener wait
  (`lib/engine/transport.mjs`), in the order `lib/conversation-messages.ts` `conversationMessagesPage` asked them before
  #3078 and asks them now. The database's reads beside them are not part of this check.
- **One open**: the page's own Engine reads (the Agent's details read the profile list, the head reads the Agent's
  session list) beside two first-page reads at once (offset 0, 50 messages). Visible is when the first read holding the
  session's messages lands. 24 opens, one Conversation each, in each order.
- **First byte** is the Engine's answer head to a message read, as the transport receives it, not the browser's.
- Nothing printed holds a message body, a key or an identifier: counts and times only.

## What it answered

The profile list alone, before any Run, with the Engine quiet: median 87 ms, slowest 1,072 ms of 10.

| Order | Opens | Reads | Reads not landed | Visible median / p95 | Each read median / p95 | Profile list in the read median / p95 (failed or timed out) | Session page median / p95 | Engine first byte median / p95 | Background Runs (failed) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| before #3078: profile list, then the page | 24 | 48 | 0 | 342 / 2473 ms | 343 / 2481 ms | 312 / 2435 ms (0) | 40 / 61 ms | 340 / 2473 ms | 12 (1) |
| #3078: the page alone | 24 | 48 | 0 | 48 / 92 ms | 63 / 100 ms | not asked | 63 / 100 ms | 48 / 92 ms | 12 (0) |

An earlier run with the same settings answered the same: 2,027 ms at p95 before, 76 ms after, the list 2,000 ms of it.
One background Run of the first order timed out on the loaded Engine; the check counts a mode only while most of the
team's Runs go on.

- The wait was the profile list: 2,435 of the 2,473 ms at p95. The session's page itself, its Turn-boundary reads
  included, took 61 ms at p95 in the same opens.
- The list grows with the Engine's profiles and its load: at 41 profiles on an unloaded host (an earlier run of this
  probe) both orders were visible within 122 ms at p95; at 300 profiles with the cores loaded, a seed Run's start on the
  Engine did not answer within 30 s. A list that passes the transport's 5 s deadline holds the read for that deadline
  before it asks the page, which fits the 6.2 s #3078 measured (5 s, then about a second); production was not measured
  here.
- A list that times out makes the management listener slow for every caller (`lib/engine/transport.mjs`: one call at a
  time, a wait of up to 8 s between), which fits the second attempt of #3078: three timeout and recovery pairs, and no read
  answered within its client's 7 s. With the list off the read's path, no read of the page waits on it, and none was dropped here.

What this does not answer: the browser's own paint, and a production percentile. The first three days of real use after
the release are rechecked on production's logs (#3078's thread).
