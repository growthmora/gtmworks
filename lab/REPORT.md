# Power: what a working day costs here, and what was done about it

Branch `lab/power-report`, with no pull request. The newest state is always on this page.

## 1. Rounds waiting for an answer

**ROUND 1 READY.** Answer in the chat with a message that starts `Hermes: round 1`. Each `index.html` is one file: download it and open it in a browser at 1440x900, then do the task with your own hands.

| Idea | What it takes away | Prototype | One page |
|---|---|---|---|
| **One brief, many pieces** | Asking for, correcting and copying a set one piece at a time | `lab/ideas/round-1/many-pieces/index.html` | `lab/ideas/round-1/many-pieces/IDEA.md` |
| **Run it again** | Writing the Tasks of a launch again, and repeating last time's corrections | `lab/ideas/round-1/run-it-again/index.html` | `lab/ideas/round-1/run-it-again/IDEA.md` |
| **Marks** | Explaining where a correction belongs, then reading everything again to see if it was done | `lab/ideas/round-1/marks/index.html` | `lab/ideas/round-1/marks/IDEA.md` |

If only one is built, my pick is **Marks**: it needs no extra model use, both versions of the work are already kept by the Engine (tried in the pinned image), and reviewing is the one step no Agent can take over.

## 2. The ten tasks

Measured on `main` at `991da0e67`, the production build, with the demo Company, as an Administrator, at 1440x900. Each task starts
on the page the app opens on and takes the shortest way the product offers with its own controls. Three runs; waiting is the
middle one.

| | Task | Presses | Page changes | Waiting, s | Words typed again | To remember or copy |
|---|---|---|---|---|---|---|
| 1 | Ask an Agent and put the answer on a Plan card | 10 | 5 | 2.4 | 0 | copy: the answer, to the clipboard; remember: which card on which board it is for |
| 2 | Correct an Agent while it works, then one passage of its answer | 6 | 2 | 1.1 | 0 | nothing |
| 3 | Turn a request into a Task, then review what came back | 12 | 4 | 3.2 | 131 letters | remember: what the answer advised, while the Task is written elsewhere; retype: the advice, into the Task’s description; remember: what is wrong with the work, while the reason is written over it |
| 4 | Find what an Agent said last week, and go on from it | 3 | 1 | 0.8 | 0 | remember: a word that was in it |
| 5 | Plan one piece of work on a board: who, when, label, three steps | 21 | 4 | 2.6 | 0 | nothing |
| 6 | Answer what waits on you: a question and a piece of work | 6 | 1 | 1.6 | 0 | nothing |
| 7 | Read what four Routines made overnight, and go on from one | 16 | 4 | 3.9 | 33 letters | copy: the result, by marking it; retype: which Routine it came from |
| 8 | Have an Agent do something every week | 8 | 1 | 0.6 | 0 | nothing |
| 9 | Use a file an Agent made in another Agent’s chat | 8 | 3 | 2.3 | 0 | copy: the file’s words; a picture or a PDF must be downloaded and attached again |
| 10 | Hand an answer to a teammate and ask for their word on it | 7 | 2 | 1.2 | 0 | copy: the answer, to the clipboard; retype: which conversation it came from |

How to read it:

- **A press** is one click, or one key or key pair that does something: Enter, Ctrl+V. Typing the person's own new words is not counted.
- **Waiting** is from a press until the next thing needed can be used. The local Engine answers at once, so an Agent's own thinking
  is not in it, and a real install adds its network. Nobody here waits long: the longest single wait in a clean run is 0.6 s.
- **The cost is in the path, not in the wait.** Four of the ten end with the same three moves: copy an answer, find the place it is for,
  paste it. Those are 1, 7, 9 and 10. Task 3 is the same, retyped.
- **A person can also ask the Agent to do the carrying.** One that is a member of a board can write the card itself, and any Agent can make a Task.
  That is one message and the Agent's own time. The local Engine has no model, so that way is not in the table.
- **Task 5 is the dearest.** A card's people, label, date and checklist each open a box of their own. The board has keys
  for them (D, L, M and -), which replace a click with a key, so the count stays the same.
- **Task 7 is second.** What a Routine wrote in the night is in Settings, two presses for each Routine, and the page of a run ends there: there
  is no way on from it, not even Copy.

Run it again: `bash lab/measure/up.sh <repository>` for a clean start (45 s), then `bash lab/measure/run.sh <repository> <name>`.

## 3. What merged

Nothing yet: this page was pushed before the first change.

## 4. What was left, and questions

Nothing yet.

## 5. What could not be judged here

- How long an Agent really thinks, and what its answers are worth: the local Engine is the test one, with no model.
- What a real install's network adds to each wait.
