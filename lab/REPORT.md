# Speed: what was slow, what was changed, what to read on the live install

Written 2026-12-23. Every number here was measured on one machine: a production build of each side, the pinned Engine image, 11 Agents (the live install has 11 profiles), test data only. The live install was not reached from here, so each fix has a line to read there, in "What Hermes should read".

**In short**

- The long Settings reads had one mechanism: a model list whose provider does not answer held the places every other read waited for. Fixed (1).
- The same model lists held **every message sent to an Agent**: 30 s before the Engine was given the words, with no log line saying so. Now 0.14 s (2). This was not in the brief and matters more than anything that was.
- The likeliest reason the Engine's listener went `slow` 13 times in two hours: opening one chat asked it for every other chat's session and model list (3).
- Sixteen pull requests in all, each one cause, each with its numbers.

"p50 / p95" or "p50 / max" as each says. Times in ms unless marked.

## Causes, by how much a person feels them

### 1. One provider that does not answer held every Settings part (#4228, #4250)

gtmworks's plugin answers a part's reads two at a time inside the Engine. A model list waiting on its provider kept its place for up to 20 s, and one answer was sent only when the whole call was done. That is the shape of the live readings: several parts ending together after 18 to 21 s, while `/api/env` itself took nothing.

A route that waits now gives its place back after 1 s, each answer is sent as it lands, and a route is given up at 8 s.

| With model lists that hang | Before | After |
|---|---|---|
| Sign-ins | 21.9 s | 0.63 to 0.78 s |
| Keys | 21.8 s | 0.70 to 0.89 s |
| Providers | 40.4 s | 0.91 to 1.1 s |
| Speech | 42.3 s | 0.83 to 1.1 s |
| Models | 61.7 s | 1.3 to 1.8 s |
| Which keys are out of usage | 102 s | 18 s, still unread |

| Healthy, p50 / p95 | Before | After |
|---|---|---|
| Sign-ins | 896–940 / 1219–1234 | 563–598 / 647–827 |
| Keys | 896–940 / 1220–1235 | 609–651 / 688–864 |
| Providers | 897–941 / 1221–1236 | 778–846 / 907–1046 |
| Speech | 1290–1364 / 1613–1653 | 718–771 / 819–970 |
| Models | 1292–1366 / 1615–1655 | 1131–1243 / 1278–1407 |

The target of 1 s at p95 is met here by sign-ins, keys and speech, at the edge for providers, and **not met by models** (1.3 to 1.4 s).

#4444: what each Agent makes images with takes the Engine about 31 ms where a profile's settings take 4 to 9, and it was answered among the keys and the speech, which need none of it. It comes last now. Models opened with nothing kept, three rounds of each in turn, p50 (this machine had become about half as fast by then, so read the pairs, not the figures):

| | Before | After |
|---|---|---|
| Keys | 1828, 2059, 1937 | 1387, 1521, 1426 |
| Speech | 1704, 1930, 1823 | 1299, 1422, 1372 |
| Providers | 796, 820, 749 | 308, 316, 312 |
| Models itself | 2148, 2104, 2054 | 2020, 2192, 2093 |

#4250: a message, a Task or a file dropped everything Settings had kept, so a part read before had nothing to show after any work. It no longer does.

### 2. Every message waited for the lists of models, twice (#4380)

Before the Engine was given a message, gtmworks read each Agent's sign-ins one after another and the Agent's model list two times, to answer a question that only matters when a chat is on another model than its Agent's.

| From Enter until the Engine is given the words, p50 / max | Before | After |
|---|---|---|
| An Agent | 671 / 780 | 144 / 160 |
| The main Agent | 1060 / 1615 | 391 / 715 |
| An Agent, model lists hanging for 15 s | **30256 / 30305** | 139 / 195 |
| The main Agent, the same | **30670 / 30940** | 394 / 780 |

A reply that needs no thinking is on screen after 569 instead of 1142. There is now a log line for it, `message_sent`.

#4404: the same reads behind a chosen model (38 calls of the Engine to 2; 438 to 359) and a Routine's form (43 calls to 7; 601 to 459).

### 3. Opening one chat read all the others (#4271)

An Agent's Activity list, drawn beside every chat, resumed the session of each chat listed and asked each for the Agent's whole model list.

| One chat opened, its reader having 58 with that Agent | Before | After |
|---|---|---|
| Calls of the Engine | 125 | 67 |
| Their time added up | 55.3 s | 12.7 s |
| The Company's apps shown | 9.4 s | 2.2 s |
| The Agent's usage shown | 10.4 s (max 15.6) | 3.7 s (max 3.9) |
| Listener marked `slow` | 2 in 6 opens | 0 |

#4356: every page and chat also made the Engine read its whole catalogue of apps again (57 KB, about 100 ms of its one process). It is kept for ten minutes. The Engine's work for one open: 4241–4386 to 2516–2551.

### 4. The sidebar read every chat of every Agent, every few seconds (#4305, #4310)

| | Before | After |
|---|---|---|
| Engine's processor with one tab left open | 17.7 % of a core | 10.5 % (6.8 % with nothing asking) |
| Read in 90 s by that tab | 21.0 MB | 0.1 MB |
| A chat opened cold, p50 / p95 | 322 / 874 | 223 / 773 |
| Moving to another chat | 496 / 2998 | 344 / 472 |
| Back to the one before | 317 / 420 | 251 / 313 |
| The projects of 11 Agents that have none (#4310) | 479 | 26 |

### 5. Usage asked 72 times, and never kept (#4243)

One call instead of 72: 3076–3282 to 44–49 with nothing new, 3105 to 2054 when every Agent had worked. A period read before is shown at once.

### 6. Settings › Tools (#4406)

It had never become a Settings part: a call for each Agent, three times, and nothing kept. Opened again: 2104 to 340, 37 calls to 4. The first open after a save hardly changes (2193 to 2116): see "Not fixed".

### 7. The page itself

| | Before | After |
|---|---|---|
| #4418: a chat pressed on Home, processor slowed four times (the Agents' faces hold still meanwhile) | 2025 to 2091 | 1523 to 1571 |
| The same at full speed | 503 | 458 |
| #4326: Home answers a press, cold and slowed four times (no message box's code) | 1756 | 1588 to 1635 |
| The same, the Activity log | 2374 | 2231 to 2261 |
| #4313: a Plan board opened cold, 80 ms away | 1185 / 1238 | 1095 / 1137 |
| The same, warm | 502 / 538 | 460 / 541 |
| #4321: the Agents list's own reads (11 asks of the server to 1) | 591 / 716 | 375–465 / 493–548 |
| #4318: fonts a chat downloads | 829 KB | 441 KB |

## Suspected, measured, and fine

- **A Plan board's open.** 582 cold and 590 warm on the same machine before any change; a card 147. The single live reading of 1.2 s is within its target of 3 s cold.
- **The Engine's own routes.** Alone and idle each answers in 3 to 85 ms, but the catalogue of apps (100 to 140) and the web and video backends (30 to 37 for each Agent). The five-second stops in the live log are gtmworks's own deadline, not the route.
- **Presses.** Of eleven tried with 80 ms to the server, each changes something on the page within 5 ms, but the search box (64).
- **Lists redrawn whole.** A tab left open for 30 s changes nothing but the faces: a refresh that brings nothing new draws nothing.
- **Images larger than drawn.** None on Home, a chat, Settings, Agents, the board or Numbers.
- **Team chat and a new chat's first message.** With the Engine in 175 and 221.
- **38 screens**, each opened in a new tab with everything above in it but #4406 and #4418: all but two are complete within 1.2 s. The two are Settings › Tools (now 6 above) and an Agent's Settings tab (1.7 s, showing what it read before at 0.4 s).
- **Tried and dropped, no gain:** taking out the sidebar's measuring of its Projects section; every `:has()` rule; writing out the `:is()` lists.

## Not fixed, and why

- **The Engine works on one thing at a time.** Its dashboard is one Python process with one lock around every profile's settings. With that lock held for 6 s, keys take 6.7 s (7.2 before). A first read after a save is about 1.2 s of its own work for eleven Agents, however few calls ask. This is Hermes's own code.
- **Models** at p95 is still over 1 s. Nearly half of the Engine's work for it is what each Agent makes images with. Making that a part of its own was built and measured: the model choices came 0.25 to 0.8 s sooner, the images row up to 0.3 s later, with one more request, and the whole screen was done no sooner. It is left out; say so if the choices matter more than that row.
- **A chat's shelf** comes 1.3 to 1.5 s after a cold open (2.5 to 2.9 at the start of this work). The messages do not wait for it.
- **Home loads the board's card window**, 94 KB it hardly runs. Splitting it would put a wait on the first press of a card; the gain is an estimate, not measured: about 0.05 s on a cold visit.

## What Hermes should read on the live install

Once a release with these is on it, over a working day, in the web process's log (`plan_opened` in the Plan board's):

| Line | Field | Before (your reading, or here) | Expect |
|---|---|---|---|
| `message_sent` (new) | `ms.done`, `state` `started` | no such line; up to 30 s here | p50 under 300, p95 under 1000, **none near 8000 or more** |
| `message_sent` | `ms.open` | | most of `ms.done`; if it is the larger part of a slow one, the wait is the Engine's session, not a model list |
| `settings_part_read`, `source` `engine` | `ms` for `keys`, `signIns`, `providers`, `speech` | keys 21397 worst, 1933 p50 | p50 under 700, p95 under 1100, worst under 9000 |
| the same | `ms` for `models` | 21379 worst | p50 about 1200, p95 under 1500, worst under 9000 |
| the same | `last`, `lastMs`, `lost` | | in a stall `last` is `/api/model/options` with `lastMs` near 8000 and `lost` 1 or more, on `models`, `agentModel` or `keysOut` only, while `keys` and `signIns` in the same second stay fast |
| the same | `joinMs`, `queueMs` | | near 0; a large `joinMs` says a part still waits on another's route |
| `settings_part_read`, `part` `usage`, `agentUsage` | `calls`, `ms` | 33 calls, 1591 p50 | `calls` 1; under 200 when no Agent worked since |
| `settings_part_read`, `part` `apps` | `ms`, `slowest` | 15960 p95 | under 1500; `slowest` no longer `/api/mcp/catalog` |
| `settings_part_read`, `part` `toolKeys`, `webSearch`, `videoBackend` (new) | `source`, `calls` | not logged | a `kept` line at each open after the first; `calls` 1 |
| `settings_part_read` | share of `kept` lines | dropped by every message | a `kept` line beside nearly every `engine` line of a part opened before |
| `engine_state` | `listener` `management`, `state` `slow` | 13 in two hours | 0 to 2 in a day |
| `chat_opened`, `render` `open` | `ms.done` | | p50 under 300, p95 under 800 |
| `plan_opened`, `open` `cold` | `ms.firstCard`, `ms.read` | 1200 | under 1200, with `ms.read` well before the scripts end |

If `slow` still comes often, the seconds around it name the cause: look for the `settings_part_read` lines with the largest `callsMs`, and what their `slowest` is.

## Questions for Omar

1. **The Engine's one process.** The rest of the wait in Settings is Hermes working through the Agents one at a time. Should this be raised with Hermes (one lock for each profile, not one for all), or is about a second after a save good enough? Nothing here can change it.
2. **The faces hold still while a page opens.** They stop for the half second or so a pressed page takes, and go on as it lands; a pressed face still hops. It makes a chat open a quarter sooner on a slow computer. If you would rather they never pause, #4418 can be taken back by itself.

## Left with other sessions

- #4422 (tests): the Settings fan-out test sometimes counts a call of the page it has just left.
- #4361 (tests): the Apps form's test counts a redraw before the form has asked for it; it took #4380 out of the merge queue once. Fixed since, by #4408.
