# Does a summary written in the middle of a Team chat's Turn leave the Agent on the message it was working on? (#5505)

**Yes, with gtmworks's plugin; the pinned Engine alone goes back to the message before.** Measured on 2026-12-29 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with this release's managed configuration, gtmworks's plugin and the fake model of
`engine-stack/`, which took 2 seconds over a summary.

Run it again with `sh docs/engine-probes/team-chat-summary/run.sh` (about three minutes). It holds the same seven Team chats on two
Engines side by side, one that writes its summaries ahead and one that writes them when they are needed, and exits non-zero when an
answer is not the recorded one. `PLUGIN=<folder>` mounts another copy of the plugin: with the one before this ticket it fails.

In each chat message A is answered, then B comes, and B's Turn calls tools until a summary is written. "Goes on with" is the message
the last summary restates as still in progress or, when it restates none, the newest one whose own row is still there after it.

| Chat | Before, goes on with | Now, goes on with | What was said |
| --- | --- | --- | --- |
| `summarised`: B's Turn is summarised soon after A | **A** | B | each answer once |
| `kept`: 18 messages stand before A, and B's own row outlives the summary | B | B | each answer once |
| `twice`: the Turn is summarised at least twice | B, after the last | B | each answer once |
| `news`: a Task's notice begins the Turn in place of B | **A** | the notice | each answer once |
| `corrected`: a correction is sent while B is worked on | the correction | the correction | the corrected answer, never the first one |
| `stopped`: a person stops B after the summary, then writes again | **A** | B, until the stop | B is not taken up again; the new message is answered |
| `the same words`: B says exactly what A said | **A** | B | the answer twice, once for each |

The two Engines answer the same. In every chat B's stored row is `internal_notification` before the summary and after it, and gtmworks
reads A and B once each, with that kind and, but for the notice, the delivery each came by. Before, A had lost its delivery in 11 of the 14.

## Why

- Hermes files a message of its Run API as its own notification (`display_kind`), and looks for the message still owed an answer past every
  row that has a kind (`session_rules/turns.py` `_is_actionable_user_turn`, `agent/context_compressor.py` `_find_inflight_user_task`).
  Earlier messages are replayed without theirs, so it finds the one before.
- `lib/engine/gtmworks-plugin/live_message.py` gives the Turn's own row, in memory only, the same kind in a form that is false where
  Hermes asks whether there is one, before each request to the model (`pre_api_request`). Not in `pre_llm_call`: the row is not stored yet
  there. It is found by the uid the Agent holds for it (`_current_turn_message_uid`), so an earlier row is never touched.
- A summary writes the messages it keeps again without the delivery they came by, by which a Team chat names who wrote them, and a restated one
  in a row with a uid and no kind of its own. Before, that befell A, restated or not; B would now meet it too. `session_reads.py` `as_sent` reads both
  from the message's first row, which the Engine archives.
- A summary at a Turn's start was always right: the message before is kept whole there, before this change as after it.

## When it goes

Hermes's own fix is open: `NousResearch/hermes-agent` issues 147339 and 161347, pull request 154683. When the pin contains it, remove
`live_message.py` with its hook and its test, and run the probe without it. `as_sent` stays while a compaction still drops the delivery.
