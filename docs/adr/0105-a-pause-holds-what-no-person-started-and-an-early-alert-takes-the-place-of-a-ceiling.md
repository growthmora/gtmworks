---
status: accepted
date: 2026-12-30
---

# A Pause holds what no person started, and an early Alert takes the place of a ceiling on the models' use

Nothing in gtmworks stops a Company's Agents at once. A Manager ends one Agent's open replies, and its Tasks and Routines go on.
Nothing limits their use of the models, and three limits stand below Hermes's own that nobody asked for. This records what holds
work back on purpose when nobody is there, and what no longer does (Omar, 2026-12-30, #5535).

**Built** (#5937): items 1 to 7 by #5938, whose answers of the pinned Engine are in
[agents-pause](../engine-probes/agents-pause.md), and three limits of item 9 by #5582: a goal and a sub-agent take Hermes's numbers,
and a flagged command passes in a Routine's Run (`scripts/engine-managed.yml`). **Not built yet**: the Alert of item 8, and
Hermes's proposals of Routines (item 9), which wait for the Inbox that shows them.

## Context

- **Hermes has a stop** (`agent/estop.py`): one file, read by the scheduler, by the board's dispatcher and for outside events. It
  holds new work and never ends work that runs. A private Conversation and the Run of a Team chat's message do not read it, so people
  are still answered, and the goals and loops of both go on. Each of these was run on the pinned Engine
  ([agents-pause](../engine-probes/agents-pause.md)); the gateway's goals and loops that read the file are those of messaging
  platforms, which gtmworks does not use.
- An outside event that comes while it stands is accepted by the Engine and then dropped: its Run never starts, then or later.
- The same file in one Agent's profile holds its Routines and not its Tasks: the dispatcher reads its own home and the Engine's root.
- Hermes ends work that runs in its own three ways: a Task's Run, a Routine's Run (`hermes cron cancel`, which gtmworks does not
  use), and a chat's Turn.
- A Company's models run on a subscription, whose price is fixed, or on a key billed by use. A subscription that is used up stops
  people's chats with the Agents' work. Hermes waits for it by itself: it moves a Routine to the time the provider gives, and puts a
  Task back with no failure counted.
- A provider that bills by use has a monthly limit of its own: OpenAI on a project, Anthropic on a workspace, OpenRouter on a key.
- The move to Hermes v1.1.0 kept a goal at 20 Turns where Hermes allows 250 and a sub-agent at 250 steps where Hermes has no limit,
  and switched off Hermes's own proposals of Routines. No problem was behind any of them
  ([ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md)). A goal has since ended at its 20 Turns
  with its work unfinished. One more limit is Hermes's own: a command that asks for a yes is refused in a Routine's Run, and passes
  in a Task's.

## Decision

1. **A Pause holds everything no person started**: Routines, Tasks, outside events, goals and loops. It is pressed for the whole
   Company or for one Agent, and stands until it is lifted.
2. **It ends what is running of that work, at once.** A Task goes back and starts again from its beginning once the Pause is lifted.
3. **People are still answered.** A private Conversation and a Team chat go on, so that a person can ask what happened. A Task made
   in one waits.
4. **A Manager, an Administrator and the main Agent press it and lift it.** What a person paused, the main Agent lifts only when a
   Manager or an Administrator tells it to: a brake it could lift by itself would stop nothing. When the main Agent pauses the team
   it goes on working itself, to put right what it paused for, and an Alert tells the Administrators at once.
5. **The Engine holds it, by Hermes's own stop**, so it stands while gtmworks is down or updated. gtmworks adds what that file does
   not do: it ends what is running, holds one Agent's Tasks, and holds a goal or a loop of a private Conversation or a Team chat. Who pressed it,
   when and why are in the Activity log and on every page while it stands. `/pause` opens to the Roles of item 4 and does the same.
6. **After it is lifted**, a Routine that missed several times runs once, Hermes's own way. An outside event that came meanwhile was
   answered as not taken, so its sender sends it again ([ADR 0078](0078-a-public-door-for-an-outside-systems-signed-event.md), item 5).
7. **It reaches the Agents and no further.** An ad that already runs goes on spending: the page says so beside the button and links to
   the ads. Whatever gtmworks builds to publish at a set time stops with it.
8. **There is no ceiling on the models' use, for a Company or for an Agent.** When 80% of a subscription's longest window is used, an
   Alert names the Agents that used it, with the Pause beside it. A Company billed by use sets its limit in money at its provider,
   and Settings links to it. A part of the account kept back for people comes only after a person's chat was refused because the
   Agents had used the account up.
9. **The limits below Hermes's own go.** A goal and a sub-agent take Hermes's numbers. A command that asks for a yes passes in a
   Routine's Run as in a Task's, both in the Work sandbox, which holds no key. A Routine may click and type on its Screen as a Task
   does, and publishing and spending there are held by the rule's words until the press that holds them in code is built (#5538, #5570).
   Hermes's proposals of Routines are switched on with the Inbox that shows them.

## Considered options

- **Hold new work only, Hermes's own way.** Rejected: a person presses it when something goes wrong now, and a Task can run on for
  more than two hours.
- **Hold people's chats too.** Rejected: nobody could ask an Agent what happened.
- **Any Member who may write presses it.** Rejected: it can cost a Company a day's work, so it stays with those who run it. Ending one
  goal or one loop of a Team chat stays with whoever may write there.
- **A share of the account kept for people, now.** Rejected for now: the Agents would lose it every week for a problem that has not
  come.
- **A ceiling for each Agent.** Rejected: many numbers to set and to look after.
- **A limit in money held by gtmworks.** Rejected: the provider's own cannot be passed, and gtmworks's would be a second count of the
  same use.

## Consequences

- A goal that goes wrong may take 250 Turns before it ends by itself. The Alert and the Pause are what catch it sooner.
- A Task that a Pause cuts may leave something half done outside.
- What is built on Hermes's stop is run on the pinned Engine, and again at each new release of it
  (`sh docs/engine-probes/agents-pause/run.sh`): a Routine, a Task and an outside event held, both kinds of chat answered, a Routine's
  Run ended, and one run after several missed.
- The stop is a file in each held Agent's own profile, never in the Engine's home, whose stop would hold every Company the Engine
  serves and is the updater's ([ADR 0058](0058-update-now-through-an-updater-on-the-host.md)).
- One Agent's Pause took the place of the button that Settings drew as "Soon".
