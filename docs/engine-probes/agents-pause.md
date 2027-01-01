# What the pinned Engine's stop holds, and what gtmworks's Pause adds (#5938)

**Hermes's own stop, written in one Agent's profile, holds that Agent's Routines and outside events, and nothing else: its Tasks
still start, the goals and loops of its chats go on, and what runs is never ended. gtmworks's plugin does those three, and every
chat still answers its person.** So a Pause is that file in each held Agent's profile, with the plugin's watch beside it
([ADR 0105](../adr/0105-a-pause-holds-what-no-person-started-and-an-early-alert-takes-the-place-of-a-ceiling.md), `lib/engine/gtmworks-plugin/pause.py`,
`pause_ends.py`).

Measured on 2027-01-01 on `nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`,
the image `scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and plugin and the probes' fake
model. The Engine's own scheduler, dispatcher and webhook listener started the work.

| Asked | Hermes's stop alone (`agent/estop.py`) | With gtmworks's Pause |
| --- | --- | --- |
| A Routine that is due | Held, and runs once after the lift however often its time came (H7, H10) | The same (P10, P12) |
| A waiting Task | Held only by a stop in the Engine's home, which the updater uses and which holds every Company. In one Agent's profile the Task starts (H9) | Held where it waits, with no line added to its page, and starts after the lift (P10, P11, P13, P14) |
| An outside event | The Engine answers 202 and never starts its Run, then or later (H8, H11), so the event is lost | gtmworks's own door answers 503 before the Engine is asked, so the sender sends it again (`lib/agent-events.mjs`) |
| A message in a private Conversation or a Team chat | Answered (H1, H6) | Answered, at once even when the chat's goal was working (P1, P9) |
| A goal of a private Conversation, a goal of a Team chat, a loop | Go on (H3, H4, H5) | Stop, and go on by themselves after the lift (P2, P3) |
| What runs: a Task, a Routine's Run, an outside event's Run | Goes on (`hermes pause` says so itself) | Ended within seconds (P4 to P6). The Task is waiting again and starts from its beginning after the lift (P13) |
| Run now on a Routine | Runs (H2), and switches a switched-off Routine on | gtmworks's own wakers read the stop first; a person's press of Run now goes on |
| Another Company on the same Engine | | Untouched (P6, P8, P10) |
| A restart of the Engine | The file stays | It stands (P7) |
| The main Agent's tool | | It pauses the team by itself and goes on working; it lifts its own, and a person's only when a Manager's or an Administrator's own message asks (P15 to P20) |

What gtmworks does with it:

- The file is never written in the Engine's home: that stop is the updater's ([agents-update](agents-update.md)) and would hold
  every Company the Engine serves. Ours carries one more key that says which Pause wrote it, and a file without it, such as one
  written by `hermes pause`, is replaced when a Pause is pressed and left alone otherwise.
- The dispatcher is made to pass over a held Agent's Task by wrapping its `_dispatch_lane_task`, which is not a public name. Where a
  release drops it the plugin says so in the Engine's log, and the Task is put back within seconds of its start.
- A Task asked for in a chat comes back to the Agent with a line that it waits, so the chat says so (P9).

Run it again with `sh docs/engine-probes/agents-pause/run.sh` (about TIME minutes, most of it the Engine's own minute ticks); it
exits non-zero when an answer changed. `node docs/engine-probes/agents-pause/probe.mjs stop`, `chats`, `pause` or `one` asks one part
on a stack that is up.

```
ANSWERS
```
