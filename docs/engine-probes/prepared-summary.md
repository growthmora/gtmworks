# Does a summary written before it is needed leave a Conversation as one written when it is? (#5221)

**Yes, and the Turn does not stop for it.** Measured on 2026-12-25 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with this release's managed configuration, gtmworks's plugin and the fake model of
`engine-stack/`, which took 3 seconds over a summary.

Run it again with `sh docs/engine-probes/prepared-summary/run.sh` (about two minutes, most of it two Engines starting). It holds the
same two private Conversations on two Engines side by side, one with `compression.prepare_ahead` on and one with it off, and exits
non-zero when an answer is not the recorded one. `slow` is one long Turn from its first message, whose request the compaction
writes again; `quick` has 18 questions behind it and calls that take no time.

| | Question | Written ahead | Written when needed |
| --- | --- | --- | --- |
| S1 | How long does a compaction wait for its summary, and how long may the summary's call take? | 600 s, 1,200 s (900 s when first measured; #5310) | the same |
| S2 | Is the summary a prepared one (`prepared_summary` in the Engine's own telemetry line)? | Yes, in both Conversations | No |
| S3 | `slow`: does the Turn go on while the summary is written? | Yes: 3 calls went to the model meanwhile, and the compaction took 77 ms | No: it took 3,164 ms |
| S4 | `quick`: what does a compaction do that comes while the summary is still being written? | It waits for that one (2,470 ms, what was left of its 3 seconds) and starts no second | It took 3,164 ms |
| S5 | What do the session's rows say through `liveRows`? | One carrier with the summary, each message a person sent once, each answer once. In `slow` the carrier restates the request and names the request's own uid in `absorbed_message_uids` | The same |

## What to know of it

- The rows differ in one thing: a prepared summary stands for the messages there were when it was started, so the few that came after
  stay whole. That is Hermes's own rule (`agent/prepared_compaction.py` `take`).
- The Engine starts one when the last request was within 12% of the trigger (`PREPARE_BAND_RATIO`), before a batch of calls or at a
  Turn's end. At a trigger of 231,200 tokens that is the last 27,700. A Turn that takes less time over them than the summary takes
  waits for what is left of it.
- A prepared summary no smaller than the messages it stands for is not used: the Engine writes a fresh one while the Turn waits. A
  first try of this probe, with a few very long messages, met it.
- At most two are written at once in one Engine process; a third Conversation near its trigger summarises when it must.
- A summary written for a Conversation that closes before its compaction is kept on its session for the next time (`save`). One written for a
  Conversation nobody returns to was paid for and never read.
- The Engine's summary call has a total limit of its own, four times its timeout (at least 300 seconds,
  `_aux_stream_total_ceiling`), so a `context_total_ceiling_seconds` over 1,200 would change nothing alone.
- A request already larger than the model's window waits one silence limit (300 seconds), not this one
  (`run_compress_context_with_progress_timeout`, `request_exceeds_window`). A try after a cut one can meet it, as the history has grown
  meanwhile.

The probe does not say how long a real model takes: its fake one is timed. The measured waits are the ticket's (#5221).

# Does a summary that grows at each compaction hold a Turn? (#5310)

**It grows with either setting the ticket names, and at 600 seconds no compaction holds a Turn longer than that.** Measured on 2026-12-26 on the same image. Run
it again with `sh docs/engine-probes/prepared-summary/growing.sh` (about three minutes); it exits non-zero when an answer changed.

One Conversation on each of two Engines, with the measured Agent's window (272,000 tokens) and trigger (231,200), until six Turns had
waited. The fake model writes 49 tokens a second, keeps the whole summary before it and adds 36,000 characters, about what the
live Agent's added. The clock is sixty times faster: the times in the configuration are divided by the script, and those Hermes fixes in its
code by a plugin of the probe's own (`fast-clock/`). The seconds below are the Engine's; what the machine takes around a summary is
multiplied with them, so a wait reads up to a minute or so long.

| Wait | 600 s, the file's | 900 s, before |
| --- | --- | --- |
| 1 | 327 s, written (351 s) | 327 s, written (351 s) |
| 2 | 565 s, written (626 s) | 564 s, written (626 s) |
| 3 | 606 s, cut | 790 s, written (828 s) |
| 4 | 369 s: cut at 301, then Hermes's fixed text | 907 s, cut |
| 5 | 346 s, written (370 s) | 372 s: cut at 302, then Hermes's fixed text |
| 6 | 545 s, written (563 s) | 329 s, written (370 s) |

- The model writes for longer than the Turn waits, as the summary starts within 12% of the trigger.
- The fixed text is what ends the growth: the next summary starts from it, a short one. The history it stands for is lost to the Agent's
  context, a compaction sooner at 600 than at 900. The limit bounds the wait, not the length.
- The cut that comes before the fixed text waited 301 seconds here because the request had outgrown the model's window by then (above). One that
  has not waits the whole limit: the live Agent's did, and so did the prune's below.
- What 600 costs: a summary like the live Agent's third (796 seconds), or the 828-second one here, is cut unless its start in the
  background covers the rest, as it did for the one of 626. #5221 chose 900 for those, before it was known that the next one is longer still.
- A limit is one compaction's. After a cut Hermes tries again a minute later at the earliest, so one very long Turn can meet two.
- **300 seconds**, the least Hermes takes, cut four of five summaries in a first form of this probe.
- **`proactive_prune_tokens: 100000`** with the 900 seconds (`growing.sh prune`): written after 300, 592 and 809 seconds, then cut at 907 and
  at 901. The same growth, and two Turns held as before. It made compactions rarer only where nearly all of a Conversation is
  tool results over 8,000 characters (78 Turns for six tries, against 24), in a first form of this
  probe that is not kept. It shortens no result of the Turn at work, of the last 20 messages or under 8,000 characters (a repeated
  result aside), and each prune writes sent history again, which breaks the prompt cache. It stays off.
