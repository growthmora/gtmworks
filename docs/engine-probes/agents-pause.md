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
| Run now on a Routine | Runs (H2), and switches a switched-off Routine on | gtmworks's own wakers read the stop first. Pressed while the Pause stands it goes on; one already running at the press is ended, since the Engine does not keep who asked for it |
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

Run it again with `sh docs/engine-probes/agents-pause/run.sh` (about twenty minutes, most of it the Engine's own minute ticks); it
exits non-zero when an answer changed. `node docs/engine-probes/agents-pause/probe.mjs stop`, `chats`, `pause` or `one` asks one part
on a stack that is up.

```
Engine nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e
Hermes's own stop, in one Agent's profile
H1 a private Conversation answers: true
H2 Run now on a Routine: the Engine's answer, and whether it ran: [200,true]
H3 a goal of a private Conversation goes on: true
H4 a goal of a Team chat goes on: true
H5 a loop of a private Conversation goes on: true
H6 a Team chat answers: true
H7 a Routine whose time came three times: runs: 0
H8 an outside event: the Engine's answer, and whether its Run started: [202,false]
H9 a Task of that one Agent: whether its Run started: true
H10 after the lift the Routine ran once: 1
H11 and the event never came back: 0
gtmworks's Pause of one Agent, and its chats
P1 with one Agent paused while its goals work, its private and its Team chat answer a person within 5 seconds: true
P2 and its goal, its Team chat's goal and its loop go on: [false,false,false]
P3 after the lift they go on by themselves: [true,true,true]
gtmworks's Pause of a whole Company, beside another Company on the same Engine
   ended after 10617 ms
P4 the Task that worked: its status, and how its Run ended: ["ready","reclaimed","manual_reclaim: gtmworks: paused"]
P5 the Routine's Run that worked ended as: "cancelled"
P6 the paused Company's Task, Routine's Run and outside event asked the model again in the next minute, and the other Company's Task and Routine: [false,false,false,true,true]
P7 after the Engine's restart it stands: [{"scope":"team","by":"person","person":"20000000-0000-4000-8000-000000000001","reason":"the probe"}]
P8 and the other Company has none: []
P9 a person's chat answers, and a Task asked for there comes back with why it waits: true
P10 a Routine whose time came three times, a waiting Task and an outside event of the paused Company, and a Task of the other: started: [false,false,false,true]
P11 the waiting Task still waits, with no line of it on its page: ["ready",["created"]]
P12 after the lift the Routine that missed three times ran: 1
P13 the waiting Task started, and the cut one again from its beginning: [true,true]
gtmworks's Pause of one Agent, beside another of its team, and the main Agent's own
P14 one Agent paused: its Routine and its Task started, and the other Agent's: [false,true,false,true]
P15 the main Agent pauses its team by itself: [{"scope":"team","by":"agent","person":null,"reason":"Two Agents post the same ad"}]
P16 and goes on working itself: true
P17 and lifts what it paused: []
P18 a person's Pause it does not lift by itself: [{"scope":"team","by":"person","person":"20000000-0000-4000-8000-000000000001","reason":""}]
P19 nor when a Member with no right to it asks: [{"scope":"team","by":"person","person":"20000000-0000-4000-8000-000000000001","reason":""}]
P20 it does when a Manager's own message asks: []
PROBE PASSED
```
