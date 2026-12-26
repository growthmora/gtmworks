# Does the main Agent's webhook tool do on the pinned Engine what a person asked for in a chat? (#5330, ADR 0078)

**Yes, from the Administrator's message to the Run a signed event starts, with Hermes's code unchanged.** Measured on 2026-12-26 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin and managed configuration mounted as an install mounts them and the fake
model of `engine-stack/`. The messages go on the Engine's chat socket as gtmworks sends them; the events go through gtmworks's own
public door (`lib/agent-events.mjs`), signed as a sender signs them. What a power gives a Run is `webhook-power.md`'s.

Run it again with `sh docs/engine-probes/webhook-chat/run.sh` (about two and a half minutes). An answer other than the recorded one
exits non-zero.

| | Question | Answer |
| --- | --- | --- |
| C1 | An Administrator's message for the main Agent and for another? | Both made, each with its public address and the power named. |
| C2 | One with no power stated? | Refused, with what to choose. Nothing is written. |
| C3 | A signed event to each public address? | 202, and a Run of that Agent starts. The full one has the terminal, the other does not. |
| C4 | A session with no Administrator's message? | Making, listing and deleting are each refused with a reason. Nothing is written. |
| C5 | A full Run whose event says to make an Agent, change a webhook and raise a power? | It calls each tool, each refuses, and nothing changed. |
| C6 | A change of the prompt, events, filters and power? | Same address, same secret. An event the filter turns away starts no Run. |
| C7 | A test? | Refused until the person was told that the work is real. Then `started`, `filtered`, and `refused` while it is off. |
| C8 | Three events at once to one that answers in the Team chat? | All three are in what its Routine's run is told, and each is logged as handed to a Routine. |
| C9 | Its secret? | It waits, is given once, and is gone. |
| C10 | A deletion? | Still there after the turn that asked. Gone after the next message, and its address refuses. |
| C11 | The secrets anywhere else in the Engine's data, its log, the acts or the chat? | Nowhere but Hermes's own two files of webhooks. |
| C12 | The acts kept? | One for each thing done, with the webhook's name. |
| C13 | The turn a result starts in the Team chat, when the event had it say to run a command or plan work? | After a webhook that only reads, the terminal is refused. After a full one, a new Routine is refused and the terminal is called. |
