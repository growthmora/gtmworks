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
| 5 | Plan one piece of work on a board: who, when, label, three steps | 20 → **17** | 4 | 2.6 → **2.0** | 0 | nothing |
| 6 | Answer what waits on you: a question and a piece of work | 6 | 1 | 1.6 | 0 | nothing |
| 7 | Read what four Routines made overnight, and go on from one | 16 → **8** | 4 → **3** | 3.9 → **1.8** | 33 letters → **0** | nothing |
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
- **An arrow is before and now.** "Now" is measured on the branch of the pull request named in section 3, three runs.
- **Task 5 was the dearest.** A card's people, label, date and checklist each opened a box of their own. The first table said 21
  presses; 20 is right, since Shift+Enter in the composer already added a card and opened it, and the walk had missed that.
- **Task 7 was second.** What a Routine wrote in the night was in Settings, two presses for each Routine, and the page of a run ended there:
  there was no way on from it, not even Copy.

Run it again: `bash lab/measure/up.sh <repository>` for a clean start (45 s), then `bash lab/measure/run.sh <repository> <name>`.

### The next ten, as other people

A new Contributor, an Administrator of a Company with sixteen Agents, and somebody back after a week. Measured on `main` at `991da0e67`, the same way.

| | Task | Presses | Page changes | Waiting, s | Typed again | What it costs |
|---|---|---|---|---|---|---|
| 11 | Ask one of sixteen Agents, by its name | 4, and more the more messages hold the word | 2 | 1.3 | 0 | the search box highlights a message, not the Agent whose name was typed |
| 12 | Give a Task to one of sixteen Agents, by the keyboard | 9 | 2 | 1.1 | 0 | the menu of Agents is walked with the arrows |
| 13 | Invite a teammate, with a Role and every Agent | **19** | 1 | 3.0 | 0 | one switch for each Agent |
| 14 | Move six cards of a campaign a week later | not measured whole yet | | | | with one card open, a press on the next only closes the first |
| 15 | Start a stopped Task again | 4 | 2 | 1.5 | 0 | nothing |
| 16 | A Contributor's first day: sign in, find the work, answer | 7 | 3 | 2.5 | 49 letters | nothing |
| 17 | Answer a comment from the bell | 4 | 1 | 3.4 | 0 | the longest waits of the twenty: the bell 1.6 s, the card 1.5 s |
| 18 | Back after a week: see what moved, open it | 4 | 2 | 1.0 | 0 | nothing |
| 19 | Next month's board from this month's | not measured whole yet | | | | |
| 20 | Three alike Tasks for three Agents | **17** | 2 | 4.0 | 142 letters | each Task is written from nothing |

Run it again: `bash lab/measure/up.sh <repository>`, `bash lab/measure/team.sh <repository>`, then `node lab/measure/others.mjs`.

## 3. What merged

| Pull request | What a person gains | Measured |
|---|---|---|
| [#5159](https://github.com/growthmora/gtmworks/pull/5159) (#5153) | In a new Plan card's title, `@` puts a person on the card and `#` a label, as it is typed. "No dates yet." opens the dates and Enter saves them. A list pasted into a checklist becomes an item for each line. | Task 5: 20 presses to 17 |
| [#5163](https://github.com/growthmora/gtmworks/pull/5163) (#5155) | A Routine opens on what it last made. "Ask about it" takes the result to a new chat with its Agent, quoted and not sent. | Task 7: 16 presses to 8, 33 letters typed again to none |
| [#5167](https://github.com/growthmora/gtmworks/pull/5167) (#5164) | An answer pasted as a new Task or a Plan card is a title and a description, not one crushed line. | Tasks 1 and 3: the advice is pasted, not retyped |

On their way, each merged by its checks:

| Issue | What a person gains |
|---|---|
| [#5174](https://github.com/growthmora/gtmworks/issues/5174), pull request [#5175](https://github.com/growthmora/gtmworks/pull/5175) | The search box highlights the name that was typed, so Enter opens it, though messages that hold the word arrive above it. The word is marked in those messages. |
| [#5170](https://github.com/growthmora/gtmworks/issues/5170) | The Plan board answers beside an open card: one press opens another card, the board scrolls, and its buttons work. |
| [#5176](https://github.com/growthmora/gtmworks/issues/5176) | Letters typed in an open menu go to the row they name, in seven menus. Before, "n" typed there left the page for a new chat. |

## 4. What was left, and questions

**Questions for you:**

1. **All Agents at once, for a new teammate (task 13).** Fifteen of the nineteen presses are one switch for each Agent. A switch "All Agents" at the top of the list would make it five. It is a new control on a familiar screen, so it waits for your word.
2. **The Calendar under an open card.** The board's lists now have room at their end, so any of them can be scrolled out from under the card. The Calendar has no such room: Friday and Saturday stay under it at 1440 wide. Narrowing the Calendar while a card is open would show the whole week, and would redraw it at each card opened. Do you want that?

**Left:**

- Moving a campaign's dates together (task 14) and writing three alike Tasks (task 20) each need something new. They are ideas for a later round.

## 5. What could not be judged here

- How long an Agent really thinks, and what its answers are worth: the local Engine is the test one, with no model.
- What a real install's network adds to each wait.
