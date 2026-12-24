# The Engine on Hermes v1.1.0: a trial

**Verdict for the data: go.** An install's data moves to v1.1.0 whole, and it can go back to v0.23.0 without a backup.
**Verdict for the merge: not yet.** The known faults are fixed on `lab/engine-v1.1.0`, but about forty of the Engine probes and the app in a browser have not been run on it yet. This page is updated as they are.

*24 December 2026. Docker works here: what follows was run on the two real images, started from the install's own `scripts/engine-template.yml` with the real work sandbox. The model was a stand-in. No real model account was used and nothing was spent.*

## Can an install go back?

**Yes, and today's updater already does it the right way.** Putting the previous release's files and image back is enough. The Engine's data does not need to be put back.

What it rests on:

- v1.1.0 only adds to an Engine's database: 5 tables, 3 columns, some indexes and triggers. Nothing is removed or moved.
- The same Company was started on v0.23.0, then v1.1.0, then v0.23.0, then v1.1.0 again, and used on each.
- After each step 83 things were read and compared (64 on the first round). Only version numbers differed, and in one twice-compacted chat three rows had another number with the same words.

How to go back by hand, for one Company: put the previous release's `scripts/engine-*` files and its plugin folder back, then `docker compose up -d` in the Engine's project. By the updater: a failed update does this by itself (`restore_previous_engine`).

What was **not** tried going back: data written with a real model, whose hidden reasoning the stand-in does not write; and an install that ran on v1.1.0 for weeks.

## What the Company held

Three Agents, one with changed settings; a long Arabic chat compacted twice; a chat with a picture, a file and a sub-agent; a branch; a reaction; two Team chats; memory and a Skill the Agent wrote; Routines (one that ran, one paused); a board with a finished Task, a parked one and a comment; an App with one sign-in shared by two Agents, whose vendor changes the key at each renewal; three ChatGPT accounts in a set order with one off (made-up accounts); an API key.

On each release every one of these was then *used*: the chats went on, the Agents remembered, the Routine ran, a new Task was worked in the sandbox, the App renewed its sign-in, and search found the new words.

## An update cut off halfway

| When the power went | Times | What happened next |
|---|---|---|
| At a set second of v1.1.0's first start, from 2 to 24 | 10 | v1.1.0 started again and had everything (6 times), or v0.23.0 did (4 times) |
| In the very moment the databases were being changed, some half done | 5 | The same: v1.1.0 twice, v0.23.0 three times |
| **After the new files were on disk, before the Engine was replaced** | 1 | **The old Engine does not start again.** Its own start hooks are the new release's and refuse the old Hermes. Nothing is lost: when the update was finished, all was there |

The last row is the one gap. It lasts from the moment the new files are written until the Engine is replaced, and it needs the Engine or the server to restart in just that time. The Company's Agents are then down until the updater's next run finishes the update or puts the old files back. That the updater does so by itself was read in its code, not run here.

## A restored backup

A copy taken on v0.23.0 was put back and started on v1.1.0. A copy taken on v1.1.0 was put back, started on v1.1.0, used, and then started on v0.23.0. All was there. These were copies of the Engine's volumes, made with everything stopped; the `gtmworks backup` and `gtmworks restore` commands themselves were not run on this branch.

One thing to know, which is not new in v1.1.0: an App whose vendor changes the key at every renewal needs a new sign-in after an *older* copy is put back, because the copy holds a key that has been used.

## How long an Engine stands still

**About 32 seconds for each Company**, from the stop of the old Engine to a healthy new one, on a machine with 4 cores. It was the same with a database of 485 MB and 240,000 messages as with a small one. Added to it is the time the updater waits for running work to end. The new image is a download of 1.45 GB (v0.23.0: 1.12 GB) and is 5.9 GB on disk (4.6 GB); both are on the disk during the update.

## What stood in the way, and where it is now

| # | What a person would have met | Now |
|---|---|---|
| 1 | **No Engine starts.** All three start hooks look for text that v1.1.0 no longer has. | One hook is gone, as Hermes has the setting itself. The two for the subscription accounts have new text at the same scope, and the check CI runs on them passes unchanged. |
| 2 | **Private chats never answer.** Hermes now hands them to another of its processes. | Kept as they were by Hermes's own switch, `dashboard.sessions: legacy`. |
| 3 | **The sidebar lists no chats**, for any Agent. | Fixed in the plugin. |
| 4 | **No App can be signed in to.** Hermes shows a sign-in only to the Agent it names. | Fixed in the plugin and the driver. |
| 5 | **gtmworks's plugin does not load whole.** Hermes rewrote its session store and moved the code that connects Apps. | What moved is named in two files of the plugin. |
| 6 | **Ad spend, sales and a Routine's look for something new find no App.** | Fixed in the plugin. |
| 7 | **In a Team chat the answer appears only when it is finished**, not while it is written. | Solved in the plugin. Hermes should offer this itself. |
| 8 | **The Agent of a new Team chat thinks it is in Hermes's desktop app**, and loses what gtmworks tells it about its chat. | Solved: old and new Team chats are read alike. |

## What Hermes would now do by itself

Each of these is held as it was, for every Agent.

| What | Why |
|---|---|
| Downloads its phone app's connector into every Agent, and any plugin it marks that way later | An Agent's plugins are the ones an Administrator put on it (ADR 0087) |
| Moves plugins to newer versions | An Administrator pressed one exact version (ADR 0087) |
| Sends the keys a Skill asks for into the work sandbox | The sandbox holds no key (ADR 0018) |
| Proposes Routines, by a card gtmworks does not draw | Nobody could answer the card |
| Asks the model after a Turn what the person might type next | One more paid request each time, shown nowhere |
| Lets a goal run 250 Turns; it was 20 | It spends |
| Lets a question wait 90 seconds; it was an hour | A person who steps away would lose the question |

## Decisions this needs from the owner

1. **Hermes says `hermes dashboard` is on its way out**, and gtmworks speaks to it for nearly everything: private chats, settings, Apps. It works in v1.1.0 and no end date is named. Moving off it is a piece of work of its own, to plan before the next large bump.
2. **Google Gemini with Google's own key has no model after the update** (found by the session of #4864).

## Still to do here

The other probes, with each answer beside the old one; the app over the new Engine, in a browser; the measurements; the pull requests this would become; what in v1.1.0 is worth offering later.
