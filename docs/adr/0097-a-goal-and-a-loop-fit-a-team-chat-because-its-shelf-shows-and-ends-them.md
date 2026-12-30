---
status: accepted
date: 2026-12-26
---

# A goal and a loop fit a Team chat, because its shelf shows them to every Member and ends them

Ticket #5069. It changes item 2 of [ADR 0090](0090-slash-in-a-team-chat-runs-on-its-bot-chat-and-leaves-out-what-does-not-fit-a-shared-chat.md):
`/goal` and `/loop` were left out of a Team chat because each "sets work going on in the chat with nothing on the screen to show or stop
it". Now something does. The rest of ADR 0090 stands.

## Context

- Hermes keeps a goal and a loop on a Bot Chat as it does on any session, and begins their Turns by itself: a goal's next Turn once the one
  before it ended, a loop's run when it is due (`docs/engine-probes/team-chat-viewer.md`, question 7). `session.control.read` answers
  what stands, `session.control` pauses, resumes and ends it, and `session.control.update` tells every viewer of a change.
- The message that begins such a Turn is a `user` row the Engine writes: its instructions round the goal's or the loop's words.
- `session.interrupt` pauses a goal and leaves a loop as it was.

## Decision

1. **The shelf is what makes them fit.** It stands above the Team chat's box, in the private Conversation's own parts, while there is a goal or a
   loop, and every reader of the chat is told each change on the live read they already have.
2. **It belongs to the chat, not to who set it.** Any Member who may write pauses either, clears the goal and stops the loop. Setting
   one going again needs the Role that may start it (`lib/engine-commands.mjs`), because it starts work. A Viewer sees the shelf and has no
   button. gtmworks's server reads the Role at each act. One act is the server's own, under no person's Role (#5553): a gate a goal holds (a
   command line the Engine runs after each Turn) is removed as soon as it is read, before a Turn begins, and a goal that keeps it is paused.
3. **One more named call of gtmworks's plugin route, `control`**, which reads the two or does one of six acts: pause, resume or clear the goal; pause,
   resume or stop the loop. A caller names an act and when the goal or the loop it is for was set, and nothing else, as with every call of the
   route. An act for one that another Member replaced meanwhile is refused, and nothing is done to the new one.
4. **Stop is Stop.** The plugin pauses a loop before it interrupts, and what still stands after it, so no Turn begins behind a person's
   Stop until someone resumes. It is done inside the Engine, in the one call, because a page that asked for the pause afterwards could be gone.
   A Stop that comes as a Turn ends holds them too, whichever Turn runs by then: the person asked the chat to stop, and the shelf sets them going again.
   With no Turn left to stop, what stands is read from the Engine then, never from what the page last heard, and a Stop the Engine did not answer is said to have failed.
   If the Engine does not take the pause, the shelf still shows the goal or the loop as active.
5. **A Turn the Engine began by itself is one short line** ("Went on with the goal", "Loop, run 3"), known by the first line of the Engine's own
   message. None of its instructions leave gtmworks's server, and none is drawn as a person's.
6. **Neither runs where nothing would show it.** With a plugin of an earlier release, which has no `control`, the command is not run and the chat
   says the Agents need their update.
7. **gtmworks keeps none of it.** What stands is read from the Engine each time the watch attaches; no table holds a goal or a loop.

## Considered options

- **Only the Member who set it may end it.** Rejected: the Agent works in everybody's chat, and the one who set it may be away.
- **A record of who set or paused it.** Left out: the chat shows who wrote the goal, and Hermes keeps no name with either.
- **The page pauses after a Stop.** Rejected: a loop's run could begin between the two calls.

## Consequences

- The first lines of the Engine's messages are read by gtmworks. Question 7 of the probe runs at each bump of the Engine pin and fails when they change.
- `/subgoal` and `/heartbeat` are older names of `/goal add` and `/loop` on the pinned Engine, which lists neither. They keep their Roles here for
  an Engine that does.
