# The Engine on Hermes v1.1.0: a trial

**First version, 24 December 2026. No verdict yet.** The branch `lab/engine-v1.1.0` starts, runs Agents and shows their work on the real image. The data tests, the app over it and the measurements are still to come.

Docker works in this environment, so what is said here was run on the real images unless it says "read in the code".
Every Engine used a stand-in for the model. No real model account was used and nothing was spent.

## What stood in the way, and where it is now

| # | What a person would have met | Now |
|---|---|---|
| 1 | **No Engine starts.** All three start hooks look for text that v1.1.0 no longer has, and stop the start. | One hook is gone: Hermes has the setting itself. The two account hooks have new text at the same scope, and the check CI runs on them passes unchanged. |
| 2 | **gtmworks's plugin does not work.** Hermes rewrote its session store and moved the code that connects Apps. | The names that moved are in two files of the plugin, which work on both releases. |
| 3 | **Private chats never answer.** Hermes now hands them to another of its processes. | Kept as they were by Hermes's own switch (`dashboard.sessions: legacy`). That way is on its way out: see "Later". |
| 4 | **In a Team chat the answer appears only when it is finished**, not while it is written. | Solved in the plugin. Hermes should offer this itself. |
| 5 | **A new Team chat's Agent thinks it is in Hermes's desktop app**, and loses what gtmworks tells it about its chat. | Solved: old and new Team chats are read alike. |

## What Hermes would now do by itself

Each of these is held off on the branch, for every Agent.

| What | Why it is held off |
|---|---|
| Downloads its phone app's connector into every Agent, and any plugin it marks that way later | An Agent's plugins are the ones an Administrator put on it (ADR 0087) |
| Moves plugins to newer versions by itself | An Administrator pressed one exact version (ADR 0087) |
| Sends the keys a Skill asks for into the work sandbox | The sandbox holds no key (ADR 0018) |
| Proposes Routines, by a card gtmworks does not draw | Nobody could answer the card |
| Asks the model after each Turn what the person might type next | One more paid request each time, and gtmworks shows it nowhere |
| Lets a question wait 90 seconds; it was an hour | A person who steps away would lose the question |

