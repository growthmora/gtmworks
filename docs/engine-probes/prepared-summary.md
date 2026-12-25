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
| S1 | How long does a compaction wait for its summary, and how long may the summary's call take? | 900 s, 1,200 s | the same |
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
  meanwhile; the 900 seconds do not lengthen that try, they and the earlier start make the first cut rarer.

The probe does not say how long a real model takes: its fake one is timed. The measured waits are the ticket's (#5221).
