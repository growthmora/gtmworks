# The pages' switch while people and Agents work (#4495)

What `./ci.sh install pages-switch` measured on a real install, with the version before and the new one both real builds. The design is [ADR 0088](../adr/0088-the-pages-move-to-a-new-release-beside-the-ones-that-serve.md). The path is off on every install until #3506 has judged it.

Replay: `./ci.sh install pages-switch` on a machine with 22 GB free, or on a runner `gh workflow run ci.yml --ref <revision> -f install_area=pages-switch`. The area fails when any journey fails once, or waits 2 seconds.

## The switch of 2026-12-24, twice, at `7b66a5a5`

GitHub runners with 4 CPUs, which also ran the browser, the builds and the registry: runs 51552723383 and 51552765467. The release changes the pages, the worker, the Plan board and one staged migration. Under way: a reply of 600 words, a permission request with a draft beside it, three messages, three moves of a card, one job that came due with no worker, 15 reminders, and four open tabs.

| What a person waits for | Asked | Failed | Longest, run 1 | Longest, run 2 |
|---|---|---|---|---|
| Opening a page | 512, 510 | 0 | 408 ms | 336 ms |
| Opening the Company | 308, 307 | 0 | 777 ms | 516 ms |
| Reading the board | 511, 510 | 0 | 804 ms | 668 ms |
| Writing a comment | 385, 383 | 0 | 822 ms | 708 ms |
| Following a link in a tab from before | 220, 219 | 0 | 508 ms | 435 ms |
| Moving a card, as things moved | 3, 3 | 0 | 623 ms | 499 ms |
| Sending a message, as the takeover began | 1, 1 | 0 | 290 ms | 319 ms |
| Sending a message, right after the takeover | 1, 1 | 0 | 1792 ms | 1550 ms |
| Sending a message, as the worker changed | 1, 1 | 0 | 726 ms | 480 ms |
| Answering the permission request, after it | 1, 1 | 0 | 255 ms | 250 ms |

The message right after the takeover is the nearest to the limit: it is the first the new process handles, in the second in which it takes everything over. It waited 2080 ms in one run before the new version's pages were asked several times over in private, and 1550 to 1936 ms in the four runs after that. The pages were warm by then and the way a message is taken was not: a process that does not hold yet passes such requests on. Since then the check asks that too. On a machine of 4 CPUs kept busy by 6 loops, with a fresh new version each time, the first message then waited 96 to 171 ms in six switches, against 210 to 288 ms without it.

| | Run 1 | Run 2 |
|---|---|---|
| From the updater seeing the build published to its being live | 52 s | 46 s |
| From its being built to its being live | 75 s | 69 s |
| Of that, private start and checks | 19 s | 18 s |
| From the takeover to the timers' new owner | 7.8 s | 6.1 s |

Nothing was lost, doubled or cut: every word of the reply once and in order, each message one Turn, the command and the job once, the 15 reminders told and mailed once (by one version or the other), one worker's end before the next one's start, and the same containers for the Engine, the work sandbox and its helpers. No page loaded again.

In the same runs: a version whose Company page fails was never served to one visit; one that stopped answering 25 seconds after it served gave its place back, with the comment written on it still there; runs killed at `preparing`, `taking`, `routing`, `worker`, `timers` and `switched` were each undone by the next run of the updater; a person taken off the board and the Company read and wrote nothing with the tab they had.

## Memory

Moments after each switch the second app and the second Plan board held 350 to 390 MB together. A switch asks for 1.5 GB free before it starts.
