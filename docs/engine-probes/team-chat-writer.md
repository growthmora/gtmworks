# Whose message does a Team chat's turn answer? (#4607, ADR 0084)

**The plugin knows, for every turn, with Hermes's code unchanged.** Measured on 2026-12-24 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin mounted as an install mounts it and the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/team-chat-writer/run.sh` (about two minutes). An answer other than the recorded one exits
non-zero. The messages are sent as gtmworks sends them, by two people and a third, into the main Agent's one Team chat.

| | Question | Answer |
| --- | --- | --- |
| W1 | An Administrator asks to read the team, then a Member, then an Administrator? | Done, refused, done. |
| W2 | A Member, an Administrator, a Member and an Administrator, all sent while the first one's turn runs? | Each turn acts as its own writer, both times it calls the tool. |
| W3 | A message that names no writer, as a Routine's result is? | Refused. |
| W3 | An Administrator whose Role is taken away while their turn runs? | Refused from then on. |
| W3 | Another Agent's message whose words say an Administrator wrote it? | Refused. |
| W3 | A sub-agent of an Administrator's turn? | Refused. |
| W4 | An Administrator asks to remove an Agent, and the tool is called again in the same turn? | It asks both times. |
| W4 | A Member then says yes? | Refused, and the Agent is still there. |
| W4 | Another Administrator says yes? | They are asked themselves; the Agent is still there. |
| W4 | The first Administrator asks again, and says yes in a new message? | The Agent is removed. |

## How it is known

- `POST /v1/runs` takes `author: {id, name, is_bot}`. A Run on a session that is busy is queued with it, and it is the turn's own
  when that turn starts (`gateway.session_ingress.admission_author`). The plugin's `pre_llm_call` hook and its tools read the same.
- An input with an author is refused past 16,200 characters (`gateway/session_bot.py`).
- A sub-agent's result is written into the session as a row of its own, sometimes in the middle of another turn. It starts no turn
  of the person's, and changes nobody's right.
