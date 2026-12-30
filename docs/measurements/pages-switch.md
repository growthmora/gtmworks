# The pages' switch while people and Agents work (#4495)

What `./ci.sh install pages-switch` measured on a real install, with the version before and the new one both real builds. The design is [ADR 0088](../adr/0088-the-pages-move-to-a-new-release-beside-the-ones-that-serve.md). The path is off on every install until #3506 has judged it.

Replay: `./ci.sh install pages-switch` on a machine with 22 GB free, or on a runner `gh workflow run ci.yml --ref <revision> -f install_area=pages-switch`. The area fails when any journey fails once, or waits 2 seconds.

Since #5322 each run keeps `pages-switch-evidence.json`, on a runner in the `install-lane` artifact, also when it fails: the revision, both builds, each phase's start, every request's start, end, status and phase on one monotonic clock, the tabs' sockets with when each closed, and the faults. The same journeys run for at least 30 seconds before the switch begins, kept apart as the phase `control`: what the same machine does at rest. `node scripts/pages-switch-evidence.mjs <file>` reads the totals the log prints from it, for each journey, phase and the control. A file with no control, or with too few requests for the cadence, is inconclusive, never passed. The runs below were made before it and have neither.

## The switch of 2026-12-24, twice, at `046e71d3`

GitHub runners with 4 CPUs, which also ran the browser, the builds and the registry: runs 51565517899 and 51565555404. The release changes the pages, the worker, the Plan board and one staged migration. Under way: a reply of 600 words, a permission request with a draft beside it, three messages, three moves of a card, one job that came due with no worker, 15 reminders, and four open tabs.

| What a person waits for | Asked | Failed | Longest, run 1 | Longest, run 2 |
|---|---|---|---|---|
| Opening a page | 517, 518 | 0 | 285 ms | 213 ms |
| Opening the Company | 311, 311 | 0 | 548 ms | 294 ms |
| Reading the board | 517, 518 | 0 | 610 ms | 448 ms |
| Writing a comment | 388, 389 | 0 | 613 ms | 383 ms |
| Following a link in a tab from before | 222, 222 | 0 | 286 ms | 204 ms |
| Moving a card, as things moved | 3, 3 | 0 | 561 ms | 319 ms |
| Sending a message, as the takeover began | 1, 1 | 0 | 193 ms | 256 ms |
| Sending a message, right after the takeover | 1, 1 | 0 | 1271 ms | 813 ms |
| Sending a message, as the worker changed | 1, 1 | 0 | 624 ms | 512 ms |
| Answering the permission request, after it | 1, 1 | 0 | 157 ms | 153 ms |

The message right after the takeover is the nearest to the limit: the new process handles it in the second in which it takes everything over. Before these two runs it waited 1184 to 2080 ms in seven, as it was also the first message the process ever handled: one that does not hold yet passes such requests on, so the private check had warmed its pages and not this. The check now asks that too. Measured side by side on a machine of 4 CPUs kept busy by 6 loops, with a fresh new version each time, the first message waited 96 to 171 ms in six switches, against 210 to 288 ms without it.

| | Run 1 | Run 2 |
|---|---|---|
| From the updater seeing the build published to its being live | 41 s | 33 s |
| From its being built to its being live | 63 s | 49 s |
| Of that, private start and checks | 18 s | 16 s |
| From the takeover to the timers' new owner | 5.9 s | 4.4 s |

Nothing was lost, doubled or cut: every word of the reply once and in order, each message one Turn, the command and the job once, the 15 reminders told and mailed once (by one version or the other), one worker's end before the next one's start, and the same containers for the Engine, the work sandbox and its helpers. No page loaded again.

In the same runs: a version whose Company page fails was never served to one visit; one that stopped answering 25 seconds after it served gave its place back, with the comment written on it still there; runs killed at `preparing`, `taking`, `routing`, `worker`, `timers` and `switched` were each undone by the next run of the updater; a person taken off the board and the Company read and wrote nothing with the tab they had.

## Memory

Moments after each switch the second app and the second Plan board held 300 to 390 MB together, over four runs. A switch asks for 1.5 GB free before it starts.
