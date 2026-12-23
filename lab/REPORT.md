# Making gtmworks feel instant: report

First version, 23 December 2026. The work goes on; this file is kept current.

Everything here was measured on one machine with test data: one Company of 18 Agents, 60 Conversations (one of 2,000 messages) and 17 Routines. The live install was not reached. Its figures below are the ones Hermes read.

## Where it stands

Three changes are on `main`, three more are open. What they do, by what they save:

| What was slow | What it is now | Pull request |
|---|---|---|
| Every page asked for the projects twice, the Agents' Abouts twice, and the apps whether it showed them or not | Projects and Abouts once, apps only where they are shown. Three calls fewer on nearly every page (Apps one) | #4513, merged |
| Settings › Providers asked every Agent's whole model list only to learn that no key is out | Only the Agents that hold a key back are asked. Engine work for one open 4737 → 2777 ms of processor | #4524, merged |
| The Engine worked out every Agent's settings again at each read | Only after their files are written. Engine work for one open of Providers 4068 → 3176 ms; for 18 Agents the read of their variables went from 573 to 31 ms | #4527, merged |
| Numbers, and the sidebar in every open tab, asked the Engine for each Routine's history one at a time | One answer for all Agents. Engine work for one open of Numbers 1809 → 109 ms; one open tab costs the Engine about 440 ms a minute, not 1600 | #4545, open |
| The Agent's details panel asked for its ten or so parts before the chat asked for its messages | Messages first, then the panel; a closed panel asks for nothing. A press to the long chat complete 2599 → 1531 ms (processor slowed two times); on a phone 25 → 16 calls | #4546, open |
| The first person to open Settings after an update waited for the Engine to load things nobody had asked for yet | Loaded by itself a few seconds after the Engine starts | #4559, open. Settings › Providers opened 45 s after a restart: about 17 s → 5.4 s |

"Processor" is the work done, not the time waited. On the live server, which loses more than a quarter of its processor to other machines, that is the figure that carries over best.

## What Hermes asked about

**The Team chat became slower with the details panel (#4337).** Confirmed. The panel's reads left before the chat's own, and a browser opens six connections at a time, so the messages waited behind them. #4546 puts the messages first. What the panel shows is unchanged.

**The first Settings open after a restart takes 8 to 12 seconds.** Two things are loaded at the first read, both Hermes's own:

- its messaging platforms, once for each start: about 3.5 s;
- each Agent's plugins, once for each Agent: 0.33 to 0.43 s each, so about 7 s for 18.

They can be loaded ahead, and #4559 does it, one Agent at a time with a rest between.

**`/api/projects` and `/api/board/every`.** #4513 halved the first. The second is still read twice by a page that shows a board count and the board's events, and is next.

## What to read on the live install

After each update, on the same pages as before:

| Look at | Expect |
|---|---|
| Calls to the server for one fresh open (browser, network tab, filter `/api/`) | Team chat about 23 to 25 of the 27 read last; Numbers 3 fewer than its first reading |
| `/api/projects`, `/api/settings-parts?abouts` | Once for one open |
| Log lines of `routines`, `p50` | Well below the 1498 ms read first, once #4545 is in |
| Log lines of `keysOut`, `keys` | Well below 10313 and 882 ms |
| `/api/agent-routines` on a press to Numbers | No longer the last to end |
| A press to a chat: the order of the calls | The chat's messages leave before the panel's (`usage`, `routines`, `skills`), once #4546 is in |
| Settings › Providers opened one minute after an Engine restart | No first read of 8 s or more, once #4559 is in |

## Suspected and found fine, or tried and dropped

- **Keeping the Engine's compiled Python files between starts.** The first read of an Agent's variables went from 4.77 to 4.29 s and the start from 10.4 to 9.6 s, for 76 MB. Too little, and a folder the Engine can write its own code to would let an Agent change that code.
- **The panel waiting for the chat's read to end.** It made the panel later and the messages no sooner than waiting until they are asked for.

## What stands in the way

- **The Engine is never idle.** With no page open at all it takes about 7 s of processor a minute here, all of it Hermes's own housekeeping. On a shared machine every page waits behind it.
- **One Python process.** Reads asked together are worked out one after another, so the only real gain is to ask for less.

## Still to do

The board's second read; the first message in a chat the Engine does not hold ready; the size of Settings › About (about 6,000 elements); the 87 app logos; fonts; the long chat drawn twice as it opens; the phone. The first table and the presses, before and after on one quiet machine, go here at the end.

## Questions for Omar

None yet.
