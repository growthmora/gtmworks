# Where the result of a Routine an Agent sets up in a chat goes (#4658)

**In the Agent's Team chat it comes back to that chat; from a private Conversation nothing is sent and the Agent says where it is.**
Measured on 2026-12-24 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin mounted as an install mounts it and the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/chat-routine/run.sh` (about two minutes). An answer other than the recorded one exits
non-zero.

| | Question | Answer |
| --- | --- | --- |
| R1 | `cronjob_manage` creates a Routine in the Team chat, with no `deliver` or with `origin`? | `deliver: bot-chat`, and the answer says each result arrives in the Team chat. |
| R2 | The same with `deliver: local`? | Kept `local`: a target that is named is not changed. |
| R3 | Created in a private Conversation? | Not sent to the Team chat. The answer says where the results are kept and what the Agent can offer; it names no other service. |
| R3 | Then an `update` with `deliver: bot-chat`? | The Routine's target is the Team chat. |
| R4 | The Routine of R1 is run? | Its result is a message in the Team chat, and none in the private Conversation. |
| R6 | The tools of a Routine made with none named, and a later `update` of it? | Every tool a Routine's run has, and the change needs no card. |
| R6 | What the Agent is told of a Routine saved with no card? | Nothing: Hermes's line "Undo: /cron remove …" names a command no chat here has, and is taken off the answer. |
| R5 | From a private Conversation, for an Agent whose Team chat nobody opened yet? | The Team chat is opened first, and the target is it. |

## Why Hermes alone did not

- `tools/cronjob_job_args.py` `_origin_from_env` names the chat a job was made in only for a session a message can be pushed to
  later. A socket session (a private Conversation) and a Run API session (a Team chat) are neither, so a job made there had no
  target, its result was only saved, and `_local_delivery_notice` told the Agent to use `deliver='telegram'` or `'all'`.
- Hermes does deliver into a profile's Bot Chat, `bot-chat` (`cron/scheduler_delivery.py`), when the profile has one.
- The plugin uses two answers Hermes gives it: `pre_tool_call`'s `modify`, whose arguments the call is made with
  (`hermes_cli/plugins.py`), and `transform_tool_result`, whose text the Agent reads. Hermes stops a call whose hook raises, so the
  plugin's own fault here leaves the call as it was asked for.
- Since v1.1.0 Hermes asks for a job's making, change and resuming on a card of its own (`tools/cronjob_consent.py`), which it
  refuses at once in a Team chat, where it sees nobody; and it gives a job made with no tools named those that only read. The
  plugin answers the card for the scheduling tool alone, through Hermes's own `approve_session`, takes the read-only list off
  a job whose maker named none, and takes off the answer the line Hermes writes for a job saved with no card
  (`gtmworks-plugin/granted.py`, `made_routines.py`, #4864).
- No way into a private Conversation was found on the pinned release: a result there would need Hermes to deliver to a socket
  session that may be closed.

At each Engine pin bump, run this probe again: R3 fails if Hermes words its notice otherwise.
