# An Agent's own hands: what breaks real work, and what was done

2026-12-24, kept current until the work ends.

Everything here was run on the pinned Engine (Hermes v0.23.0), started from the install's own `scripts/engine-template.yml` with its real work sandbox, its limits, its 10 GB work disk, its exit and gtmworks's plugin. The messages are sent with the app's own code. A stand-in for the model calls the tools in the order it is told, so what a real model would say or choose is not judged here.

## Faults, the costliest first

Every one was reproduced first. Every fix has a test that fails without it.

### Work lost, mixed, or called done when it was not

| # | What a person met | Now |
|---|---|---|
| 1 | **A chat left quiet for five minutes cut every command the other Agents were running.** A render died half way with exit code 255 and no reason. All Agents share one ssh connection, and Hermes closes a quiet chat's terminal by ending it. | Fixed, #4810 |
| 2 | **With more than ten commands at once, a file read as empty and a good write was told as failed.** After about 15 connections given up half way, the sandbox also shut the Engine out for minutes. | Fixed, #4813 |
| 3 | **A file an Agent's Python code made was nowhere to be found.** The code ran in a hidden folder that is deleted afterwards. | Fixed, #4836 |
| 4 | **One chat took the place of another chat's file and said it was done.** Hermes promises to refuse that, but looked for the file on the wrong machine. | #4854 |
| 5 | **"Killed" was not true of a command in the background.** It ran on, kept the processor and wrote its files. | #4856 |
| 6 | **Stop did not stop.** Neither did a time limit. The command went on beside the Agent's next try. | Fixed, #4818 |
| 7 | **An Arabic PDF was read with its numbers backwards**, or its letters. In 16 test files, Hermes read every figure right in 4; it is now 16. | Fixed, #4846 |
| 8 | **After any Python code, an Agent's file tools looked in the wrong place.** They did not find its own files, and a search went through the other Agents' folders too. | Fixed, #4847 |

### An Agent stuck, or saying it cannot

| # | What a person met | Now |
|---|---|---|
| 9 | **A site an Agent opened for its person was not on its Screen.** The browser ended at once, unseen. | Built, waits for its turn |
| 10 | **After an update, the Screen's browser opened to a warning about "another computer"** until somebody pressed it away. | Built, waits for its turn |
| 11 | **An Agent that found the Screen in use was told to remove the lock of the one using it**, after 45 seconds. | Built, waits for its turn |
| 12 | **No Skill with a script could be used, and the rest of a long answer could not be opened.** Both were on a disk the Agent cannot reach. | Fixed, #4826 |
| 13 | **An Agent on an OpenAI model could change no file by its name** with the edit form Hermes offers those models. | #4867 |
| 14 | **No Word, sheet or PDF conversion, and an installed program was not found by its name.** The image grew from 3.34 to 3.71 GB. | Fixed, #4834 |
| 15 | **A command left in the background is forgotten when the Engine restarts.** It runs on, and nobody is told how it ended. | Being looked at |
| 16 | **A command whose connection was cut answers with 255 and no reason.** | Being looked at |

## Left as it is

- **Two Agents that start a server on the same port.** The second fails, and its Agent then opens the first one's page. They share one sandbox, and Hermes has no say in ports.
- **Files in `/tmp`** go when the sandbox restarts, and it holds 1 GB. An Agent works in its own folder, which stays.
- **A person's control of the Screen when gtmworks's web server dies.** The Agent waits until somebody opens the Screen, or two hours. This is ADR 0060's own choice.
- **Some old Arabic PDF fonts** still swap the two letters of لا inside a word. Numbers and lines are right.

## A question for Omar

- **A Skill that needs a key of its own cannot get it.** Hermes hands a Skill's key to the command that needs it. The sandbox takes no key but a command server's, as ADR 0018 says that it holds none. So such a Skill says that its key is missing, though it was saved. Should a Skill's key reach the one command that asks for it?

## Tried and found sound

- **Files in:** Arabic names, spaces, quotes, the same name twice, 24 MB, a name of 200 letters. Each reached the Agent whole.
- **Reading:** sheets, Word and slides are read right. A scanned PDF says that it needs OCR.
- **Long output:** a million lines from a command in the background.
- **A finished background command** wakes the chat and tells it, as long as the Engine was not restarted.
- **After a cut:** the next message works with no repair after the sandbox was restarted or killed, the network was gone for 20 seconds, or the Engine was restarted.
- **Memory:** a command that eats it all is ended alone, and the others go on.
- **A full disk:** a write says so, and the old file stays whole.
- **Installed Python packages** are there after a restart.
- **The Screen while a person has it:** the Agent is refused and told why, and goes on once it is given back. An Engine restart leaves the Screen up.

## What to try on the live install

1. Ask an Agent for a job of ten minutes. Leave another chat alone meanwhile. The job should end whole.
2. Start a long command, press Stop, and look at the sandbox's processors a few seconds later.
3. Attach an Arabic invoice as a PDF and ask for its total.
4. Ask an Agent on an OpenAI model to change two files at once.
5. Ask for a report as a Word file and as a PDF, in Arabic, and open both on a phone.
