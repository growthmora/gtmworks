---
status: accepted
date: 2026-12-30
---

# A Conversation may run on a model and a thinking level its own person picks, as a Manager or an Administrator

A Conversation ran on whatever its Agent was set to (#1095, vault decision 0096, the note of 2026-12-01 in
[ADR 0036](0036-the-move-onto-hermes-ends-at-a-count.md)). A person with one hard question, or one small one, could only change the
Agent, for everyone and for all its work. This records how one Conversation gets a choice of its own (#5604). **It supersedes that one
point of ADR 0036's note**; the rest of the note stands.

## Decision

1. **The choice is the Engine's.** The model, its Provider and the thinking level are the Engine session's own, set with `config.set`
   and read back from the session. gtmworks keeps no column, table or cache of it, and `conversations.model` stays switched off.
2. **A Conversation with no pick runs on its Agent's model and level**, as before.
3. **It is that Conversation's alone.** Every model switch gtmworks sends carries `--session`, the move off a model that is gone
   included: without it a profile that keeps its switches, or has no default model, takes the switch too.
4. **Who picks: the Conversation's own person, while a Manager or an Administrator.** It decides what every Turn costs. A Contributor
   and a Viewer neither pick nor read it, and an Administrator who writes in another person's Conversation picks nothing there. A Team
   chat and a chat not sent yet have none. The route asks the Role again. Fast mode, the model and the thinking
   effort on the Agent's Activity tab follow the same rule (#5616 had opened the last to a Contributor); whether the reasoning shows stays with whoever writes.
5. **It is for the next Turn.** While a Turn runs, or a message waits to begin one, a pick is refused: the Engine would put the model
   off to the next Turn and the level into the one that runs, so the two would part.
6. **"Use the Agent's default" puts back both.** The Engine resets the model alone, so the level is set to the Agent's current one.
7. **A picked model that is gone gives way to the Agent's** before the next Turn, as before (#2103), and who may pick is told both names.

## What the pinned Engine asks of a pick

Found by the probe ([conversation-choice.md](../engine-probes/conversation-choice.md)), each held by a test:

- A pick sent before a resumed session's agent is built is answered as set and then lost. gtmworks waits for the agent.
- A model switch puts the level back on the profile's. gtmworks sends along a level a person chose for this chat (`--reasoning`), or
  the nearest the model takes. A chat given none is sent none, or a later change of its Agent's level would not reach it (#5616).
- A resume says no level. gtmworks reads the stored session, which also opens no session for a Conversation only looked at.

## Consequences

- A Conversation on a picked model is not on its Agent's, so the check before each of its messages asks what the Providers offer, as
  it did for a session moved any other way (#2103, #4379). One on its Agent's model asks for no list.
- On an endpoint of the profile's own (`custom`), which is no Provider of a Company, the pinned Engine keeps a picked level and does
  not use it after a restart.
- A Fallback move in the Activity log names the model the session was set to, not always the Agent's: a Turn on a pick is no move.
- Which levels a model takes is known only from the model list. Before any list was read since the web process started, a Conversation on
  its Agent's own model names the Agent's level, though that model may have none; opening the control settles it.
- Lowering a person's Role leaves their pick where it is: they no longer read it or change it.
