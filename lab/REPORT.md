# An Agent's own hands: what breaks real work, and what was done

2026-12-24, checked again on 2026-12-30.

**In short:** 23 faults were found by driving real work from a person's message to the result. 20 are fixed in gtmworks and merged, 2 were fixed by Hermes v1.1.0 itself, and 1 is left with the reason. The worst was that one use of a sub-agent closed an Agent's Team chat for good.

Everything was run on the pinned Engine, started from the install's own `scripts/engine-template.yml` with its real work sandbox, its limits, its 10 GB work disk, its exit and gtmworks's plugin. The messages are sent with the app's own code. A stand-in for the model calls the tools in the order it is told, so what a real model would say or choose is not judged here.

The faults were found on Hermes v0.23.0. `main` moved to v1.1.0 meanwhile, and the fixes were run again there: `scripts/check-engine-commands.py`, 17 questions to the real Engine, passes on it.

## Faults, the costliest first

Each was reproduced before it was fixed, and each fix has a test or a check in the install job that fails without it.

### Work lost, mixed, or called done when it was not

| # | What a person met | Now |
|---|---|---|
| 1 | **One use of a sub-agent closed an Agent's Team chat for good.** Every later message was refused, also after a restart. In a private chat, the next message after a restart went into the sub-agent's conversation. Chats that were closed this way open again. | Fixed, #4931 |
| 2 | **A chat left quiet for five minutes cut every command the other Agents were running.** A render died half way with exit code 255 and no reason. | Fixed, #4810 |
| 3 | **With more than ten commands at once, a file read as empty and a good write was told as failed.** After about 15 connections given up half way, the sandbox shut the Engine out for minutes. | Fixed, #4813 |
| 4 | **A file an Agent's Python code made was nowhere to be found.** The code ran in a hidden folder that is deleted afterwards. | Fixed, #4836 |
| 5 | **One chat took the place of another chat's file and said it was done.** Hermes promises to refuse that, but looked for the file on the wrong machine. | Fixed, #4854 |
| 6 | **A Routine showed its helper's words as its result**, and not the report its Agent wrote. | Fixed, #4919 |
| 7 | **An Arabic PDF was read with its numbers backwards**, or its letters. In 16 test files, every figure was right in 4; it is now 16. | Fixed, #4846 |
| 8 | **After any Python code, an Agent's file tools looked in the wrong place.** They did not find its own files, and a search went through the other Agents' folders too. | Fixed, #4847 |
| 9 | **A command of eight minutes was thrown away at seven.** Hermes says ten are allowed. The command ran on unseen, and nothing it printed came back. | Fixed, #5595 |
| 10 | **A command left in the background was forgotten when the Engine restarted.** It ran on, and nobody was told how it ended. | Fixed, #4904 |
| 11 | **"Killed" was not true of a command in the background.** It ran on and wrote its files. | Fixed, #4856 |
| 12 | **Stop did not stop**, and neither did a time limit. The command went on beside the Agent's next try. | Fixed, #4818 |
| 13 | **A finished background command was told without its last words**, one in forty. | Fixed by Hermes v1.1.0 |

### An Agent stuck, or saying it cannot

| # | What a person met | Now |
|---|---|---|
| 14 | **In a Team chat, "I will tell you when it is done" never came true.** The result landed in the chat, and nothing woke the Agent. | Fixed by Hermes v1.1.0 |
| 15 | **A script that leaves a server running was waited for until its time ran out**, and told as "timed out". Each start in the background took ten seconds. | Fixed, #4897 |
| 16 | **A site an Agent opened for its person was not on its Screen.** The browser ended at once, unseen. | Fixed, #4879 |
| 17 | **After an update, the Screen's browser opened to a warning about "another computer"** until somebody pressed it away. | Fixed, #5596 |
| 18 | **An Agent that found the Screen in use was told to remove the lock of the one using it**, after 45 seconds. | Fixed, #4910 |
| 19 | **No Skill with a script could be used, and the rest of a long answer could not be opened.** Both were on a disk the Agent cannot reach. | Fixed, #4826 |
| 20 | **An Agent on an OpenAI model could change no file by its name** with the edit form Hermes offers those models. | Fixed, #4867 |
| 21 | **No Word, sheet or PDF conversion, and an installed program was not found by its name.** The image grew from 3.34 to 3.71 GB. | Fixed, #4834 |
| 22 | **An Agent whose sandbox was away was told something else:** to install Python, or that a command had ended by itself. | Fixed, #5594 |

### Left

| # | What a person met | Why it is left |
|---|---|---|
| 23 | **If the network between the Engine and the sandbox drops while a background command runs, it can be told as ended with -1 though it runs on.** | It is in Hermes: `fallback_exit_code` in `terminal_backends/process_registry_env_log.py`, lines 85 to 98, takes ssh's error for a "no". Both run on one server, so it needs a rare cut, and no setting or hook reaches it. |

## Faults my own fixes brought

- **The sandbox's new login shell (#4818, #4897) had three**, found by others after the merge and fixed: it could wait too long for a command that ended just as it began to wait (#5063), take a whole processor for a command that stopped itself (#5064), and kill a stopped command before it could end by itself (#5074).
- **The Screen's message (#4910)** says that another Agent has the Screen when in truth the sandbox is away. #5594 fixed it.

## Left as it is

- **Two Agents that start a server on the same port.** The second fails, and its Agent then opens the first one's page. They share one sandbox, and Hermes has no say in ports.
- **Files in `/tmp`** go when the sandbox restarts, and it holds 1 GB. An Agent works in its own folder, which stays.
- **A person's control of the Screen when gtmworks's web server dies.** The Agent waits until somebody opens the Screen, or two hours. gtmworks gives control back as the next person opens it.
- **Some old Arabic PDF fonts** still swap the two letters of لا inside a word. Numbers and lines are right.

## A question that was answered

- **A Skill that needs a key of its own could not get it.** Hermes hands a Skill's key to its Agent's commands; the sandbox took none, as ADR 0018 said that it holds no key. Asked here, and answered on 2026-12-31: pass it. #5770 does, and ADR 0114 records it. Every command of that Agent has the key once the Agent has opened the Skill, not only the Skill's script, as a command's text does not tell which one needs it. No other secret of the Agent's profile goes with it, whatever a Skill names.

## Security

No way out of the sandbox, or from one Company into another, was found, so no private report was sent. It was not searched for as such.

## Tried and found sound

- **Files in:** Arabic names, spaces, quotes, the same name twice, 24 MB, a name of 200 letters. Each reached the Agent whole.
- **Reading:** sheets, Word and slides are read right. A scanned PDF says that it needs OCR.
- **Long output:** a million lines from a command in the background.
- **After a cut:** the next message works with no repair after the sandbox was restarted or killed, the network was gone for 20 seconds, or the Engine was restarted.
- **Memory:** a command that eats it all is ended alone, and the others go on.
- **A full disk:** a write says so, and the old file stays whole.
- **20,000 small files** are made, searched and packed in seconds.
- **Two chats in one git folder**, 15 commits each at once: all 30 are there.
- **Sub-agents** that fail, or end out of order, each report back. After Stop, a result waits for the person's next message, as Hermes means it to.
- **Something remembered** is there in the next chat.
- **The Screen while a person has it:** the Agent is refused and told why, and goes on once it is given back. An idle Screen goes to sleep by itself.

## What was not driven

- **A phone.** The Screen was driven through the app's own code, not on a phone's page.
- **A real update of an install in the middle of work.** The Engine and the sandbox were restarted by hand instead.
- **The app's pages.** What the chat draws of all this belongs to `lab/chat-experience-report`.

## What to try on the live install

1. In a Team chat, ask an Agent to have a sub-agent look something up. Then write again. It should answer.
2. Ask an Agent for a job of ten minutes. Leave another chat alone meanwhile. The job should end whole.
3. Start a long command, press Stop, and look at the sandbox's processors a few seconds later.
4. Attach an Arabic invoice as a PDF and ask for its total.
5. Ask an Agent on an OpenAI model to change two files at once.
6. Ask an Agent to open a site for you to sign in to. Take over, sign in, give it back, and ask it to go on.
7. Ask for a report as a Word file and as a PDF, in Arabic, and open both on a phone.
