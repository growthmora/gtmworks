# An Agent's own hands: what breaks real work, and what was done

First version, 2026-12-24, kept current until the work ends. Everything is run on the pinned Engine (Hermes v0.23.0), started from the install's own `scripts/engine-template.yml` with its real work sandbox, its limits, its 10 GB work disk, its exit and gtmworks's plugin. The messages are sent with the app's own code. A stand-in for the model calls the tools in the order it is told, so what a real model would say is not judged here.

## Faults, the costliest first

| # | What a person met | Now |
|---|---|---|
| 1 | **Any chat left quiet for five minutes cut every command the other Agents were running.** A render died half way with exit code 255 and no reason. All Agents share one ssh connection, and Hermes closes a quiet chat's terminal by ending it. | #4810 |
| 2 | **With more than ten commands at once, a file read as empty and a good write as failed.** The sandbox refused the eleventh, and ssh wrote what it did about that into the middle of the file. | #4813 |
| 3 | **Stop did not stop.** A stopped command, or one whose time had run out, went on in the sandbox and still wrote its files, beside the Agent's next try. | #4818 |
| 4 | **The Engine could be shut out of the sandbox for minutes** after about 15 connections it had given up, as it does while the sandbox is busy. | #4813 |
| 5 | **A command left in the background is forgotten when the Engine restarts.** It runs on, and nobody is told how it ended. | Being looked at |
| 6 | **A command that prints a lot ends with a path the Agent cannot open.** | Being looked at |
| 7 | **The sandbox has no spreadsheet, Word or PDF tools for Python,** and a program an Agent installs is not found by name. | Being looked at |
