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

> **All waiting figures were measured again on 25 December.** The tool that timed them looked at the page only every half second
> once 0.3 s had passed, so a wait of 0.35 s could be written down as 0.8 s. It now looks every 20 ms. Every task was walked again on
> both builds, three runs of each, each on a server just started, and the middle one is in the tables. This machine was slower that
> day than on the day of the first baseline (sending a first message took 0.75 s against 0.5 s, on the same code), so compare before
> and now inside a row, never with a figure you remember from an older version of this page. A difference of 0.2 s or less is noise.
> Presses, page changes and words typed again are counted, not timed, and did not change.

**In short:** presses fell in 9 of the forty tasks and words typed again in 4. Waiting fell clearly in 4 (5, 6, 7 and 36) and is the same in the rest: it was never long here.

Measured on `main` at `991da0e67`, the production build, with the demo Company, as an Administrator, at 1440x900. Each task starts
on the page the app opens on and takes the shortest way the product offers with its own controls. **An arrow is before and now.**
Now, in all four tables, is `main` at `65f52e46a` with #5219 and #5225, before they merged.

| | Task | Presses | Page changes | Waiting, s | Words typed again | To remember or copy |
|---|---|---|---|---|---|---|
| 1 | Ask an Agent and put the answer on a Plan card | 10 | 5 | 3.1 → 3.0 | 0 | copy: the answer, to the clipboard; remember: which card on which board it is for |
| 2 | Correct an Agent while it works, then one passage of its answer | 6 | 2 | 1.4 | 0 | nothing |
| 3 | Turn a request into a Task, then review what came back | 12 → 13 | 4 | 3.9 → 3.7 | 131 letters → **0** | copy: the answer, once (before: remember it, and type it again); remember: what is wrong with the work, while the reason is written over it |
| 4 | Find what an Agent said last week, and go on from it | 3 | 1 | 1.2 | 0 | remember: a word that was in it |
| 5 | Plan one piece of work on a board: who, when, label, three steps | 20 → **17** | 4 | 3.0 → **2.4** | 0 | nothing |
| 6 | Answer what waits on you: a question and a piece of work | 6 | 1 | 2.0 → **1.6** | 0 | nothing |
| 7 | Read what four Routines made overnight, and go on from one | 16 → **8** | 4 → **3** | 3.1 → **2.4** | 33 letters → **0** | nothing |
| 8 | Have an Agent do something every week | 8 | 1 | 1.0 → 1.1 | 0 | nothing |
| 9 | Use a file an Agent made in another Agent’s chat | 8 | 3 | 2.5 → 2.6 | 0 | copy: the file’s words; a picture or a PDF must be downloaded and attached again |
| 10 | Hand an answer to a teammate and ask for their word on it | 7 | 2 | 1.2 → 1.4 | 0 | copy: the answer, to the clipboard; retype: which conversation it came from |

How to read it:

- **A press** is one click, or one key or key pair that does something: Enter, Ctrl+V. Typing the person's own new words is not counted.
- **Waiting** is from a press until the next thing needed can be used. The local Engine answers at once, so an Agent's own thinking
  is not in it, and a real install adds its network. The longest single waits in the forty tasks are the bell (1.7 s, of which 1.5 s
  is on purpose, section 4), an Agent's settings the first time (1.5 s, repaired in #5233), the list of ready-made Agents (up to 1.3 s) and
  the first message of a new chat (0.7 to 1.0 s). Every other wait is a second or less.
- **The cost is in the path, not in the wait.** Four of the ten end with the same three moves: copy an answer, find the place it is for,
  paste it. Those are 1, 7, 9 and 10. Task 3 is the same, retyped.
- **A person can also ask the Agent to do the carrying.** One that is a member of a board can write the card itself, and any Agent can make a Task.
  That is one message and the Agent's own time. The local Engine has no model, so that way is not in the table.
- **Task 3 has a press more and nothing to retype.** The answer is copied and pasted, and becomes the Task's title and description.
- **Task 3's waiting before is timed on the old build with today's way of doing it**, pasting; the other figures of its row are the old way's.
- **Task 5 was the dearest.** A card's people, label, date and checklist each opened a box of their own. The first table said 21
  presses; 20 is right, since Shift+Enter in the composer already added a card and opened it, and the walk had missed that.
- **Task 7 was second.** What a Routine wrote in the night was in Settings, two presses for each Routine, and the page of a run ended there:
  there was no way on from it, not even Copy.

Run it again: `bash lab/measure/up.sh <repository>` for a clean start (45 s), then `bash lab/measure/run.sh <repository> <name>`.

### The next ten, as other people

A new Contributor, an Administrator of a Company with sixteen Agents, and somebody back after a week. Measured the same way, before and now as in the first table.

| | Task | Presses | Page changes | Waiting, s | Typed again | What it costs |
|---|---|---|---|---|---|---|
| 11 | Ask one of sixteen Agents, by its name | 4 or more → **3** | 2 | 1.5 → 1.4 | 0 | nothing now; before, the search box highlighted a message, not the Agent whose name was typed |
| 12 | Give a Task to one of sixteen Agents, by the keyboard | 9 → **7** | 2 | 1.2 | 0 | nothing now; before, the menu was walked with the arrows |
| 13 | Invite a teammate, with a Role and every Agent | **19** | 1 | 2.9 → 3.0 | 0 | one switch for each Agent: question 1 |
| 14 | Move six cards of a campaign a week later | 37 → **32** (the 37 is counted, not walked: 5 presses only closed the card before) | 8 | 4.6 (before not walked) | **120 letters** | each card's two dates are read, counted a week on, and typed |
| 15 | Start a stopped Task again | 4 | 2 | 1.7 → 1.9 | 0 | nothing |
| 16 | A Contributor's first day: find the work, tick a step, ask | 7 | 3 | 2.0 | 0 | nothing |
| 17 | Answer a comment from the bell | 4 | 1 | 3.0 → 3.2 | 0 | the bell is read 1.5 s after a page opens, on purpose, so that the page comes first |
| 18 | Back after a week: see what moved, open it | 4 | 2 | 1.3 → 1.2 | 0 | nothing |
| 19 | Next month's board from this month's | 4 | 2 | 1.6 | 0 | nothing |
| 20 | Three alike Tasks for three Agents | **17** | 2 | 4.6 → 4.7 | **142 letters** | each Task is written from nothing |

Run it again: `bash lab/measure/up.sh <repository>`, `bash lab/measure/team.sh <repository>`, then `node lab/measure/others.mjs`.

### The third ten, everyday work of another kind

Planning on the Calendar, keeping order, and changing what is already set, in the same Company of sixteen Agents. Before is `main` at `389901152`. What changed these is #5199, #5201 and #5208 below.

| | Task | Presses | Page changes | Waiting, s | Typed again | What it costs |
|---|---|---|---|---|---|---|
| 21 | Move this week's work on the Calendar to another day | 6 → **5** | 2 | 1.7 | 0 | nothing now; before, the month opened at its top and was scrolled down to this week first |
| 22 | See only my cards that are due soon | 6 | 2 | 1.3 | 0 | nothing |
| 23 | Correct a message just sent | 4 | 2 | 1.9 → 1.8 | 0 | nothing |
| 24 | Add an Agent for a new kind of work | 3 | 2 | 2.0 → 2.1 | 0 | nothing |
| 25 | Give an Agent a file it keeps | 3 | 1 | 1.1 → 1.0 | 0 | nothing |
| 26 | Turn a paragraph of advice into a Task | 13 → **9** | 3 | 3.0 | 44 letters → **0** | nothing now; before, its title was cut out of the paragraph and typed |
| 27 | Put a conversation off until tomorrow | 3 | 0 | 1.0 | 0 | nothing |
| 28 | Answer a teammate in the Team chat | 2 | 0 | 0.3 → 0.2 | 0 | nothing |
| 29 | Move a Routine to another day | 7 | 1 | 1.6 | 0 | nothing |
| 30 | Ask the lead Agent about the week's numbers | 4 → **3** | 1 | 2.0 → 1.7 | 0 | nothing now; before, whoever typed straight after Ctrl+J left the page |

The files are in `lab/measure/runs/2/`; those directly in `lab/measure/runs/` are the older ones, whose waiting is not to be used.

These runs showed one wait that no table had named: the first time a dialog is opened, it stood still for a third of a second with its code already there. That is #5212 below, and is not in this table.

Run it again: `up.sh` and `team.sh` as above, then `node lab/measure/third.mjs`.

### The fourth ten, work begun again and questions between people

In the same Company of sixteen Agents. Before is `main` at `fa50630fc`. What changed these is #5216, #5219 and #5225 below.

| | Task | Presses | Page changes | Waiting, s | Typed again | What it costs |
|---|---|---|---|---|---|---|
| 31 | Find a finished Task and read its result | 2 | 1 | 0.9 → 0.7 | 0 | nothing |
| 32 | Change what an Agent is told to do | 5 | 2 | 2.1 → 2.0 | 0 | the wait: 1.5 s of it is the Agent's settings, opened for the first time. #5233 repairs that |
| 33 | See which Agent was used most this month | 2 | 1 | 1.0 → 0.9 | 0 | nothing |
| 34 | Ask a teammate about a card, on the card | 6 | 3 | 1.5 | 0 | nothing |
| 35 | Answer a teammate's question on a card | 4 | 1 | 2.7 | 0 | the bell's wait, as in task 17 |
| 36 | Go through what waits on me, one after the other | 7 | 1 | 2.2 → **1.0** | 0 | nothing now, and Enter and Escape are enough; before, Escape closed nothing after an answer |
| 37 | Write a Routine, with a look at a chat halfway | 9 | 4 | 3.3 → 3.4 | 49 letters → **0** | nothing now; before, its words were gone after the look |
| 38 | Put a fact right in what the Agents know | 4 | 1 | 1.0 → 1.1 | 0 | nothing |
| 39 | Put a link from elsewhere on a card | 3 | 2 | 1.1 | 0 | nothing: it is pasted on the open card |
| 40 | Start the next campaign from this month's board | 6 → **4** | 2 | 1.5 → 1.4 | 0 | nothing now; before, the new name was typed in front of the old one unless that was chosen first |

In task 36 my walk pressed Escape twice for nothing before, and its files say 9; the table counts a person who knows to press Close.

Run it again: `node lab/measure/fourth.mjs`.

### The fifth ten, the small acts inside a chat and a board

In the same Company of sixteen Agents, on `main` at `8e1218749`, three runs from a clean start.

| | Task | Presses | Page changes | Waiting, s | Typed again | What it costs |
|---|---|---|---|---|---|---|
| 41 | Allow an Agent what it asks leave for, and read what came of it | 3 | 1 | 1.6 | 0 | nothing |
| 42 | Answer an Agent’s question, then ask the next thing | 4 | 1 | 1.7 | 0 | nothing |
| 43 | Ask about one passage of a reply | 4 | 1 | 1.3 | 0 | nothing |
| 44 | Have an Agent follow a Skill, by its name | 4 | 1 | 0.9 | 0 | nothing |
| 45 | Get another answer, and keep the first | 4 | 1 | 1.8 | 0 | the first answer, copied before it is replaced |
| 46 | Put away everything that is done | 4 | 2 | 1.4 → **1.3** | 0 | nothing |
| 47 | Find a Task that was put away, and read it | 6 → **2** | 2 → **1** | 2.1 → **1.0** | 0 | nothing since #5282; before, which board it was on, and that it may be archived |
| 48 | Put right what an Agent remembers | 5 | 1 | 1.2 | 0 | nothing |
| 49 | Give a Task to another Agent | 5 | 2 | 1.5 → **1.4** | 0 | nothing |
| 50 | Give a chat a stronger model | 6 | 1 | 1.1 | 0 | nothing |

Task 47 was the costliest and the only one with no short way: the search box found a Task only while it was on its board. #5282 repaired that. In task 45 "Regenerate" replaces the answer it had; keeping both would be something new, so it is a note for a later round of ideas. In task 50 the scroll down to the chat's options is one of the six presses.

Run it again: `node lab/measure/fifth.mjs`.

### The sixth ten, a week's jobs of somebody who runs a team

In the same Company, on `main` at `885fa4406`, three runs from a clean start.

| | Task | Presses | Page changes | Waiting, s | Typed again | What it costs |
|---|---|---|---|---|---|---|
| 51 | Find what was agreed in the Team chat, and read it there | 2 | 1 | 0.9 | 0 | nothing |
| 52 | Make a Task wait for another | 5 | 2 | 2.0 → **1.8** | 0 | nothing |
| 53 | Write five cards for the week | 8 | 2 | 1.4 | 0 | nothing |
| 54 | Put a finished file on its card | 5 | 2 | 1.3 | 0 | nothing |
| 55 | Put a file an Agent made on a card | 8 | 3 | 2.8 | 0 | the file: saved on the computer, found there again |
| 56 | Draw a plan on a whiteboard | 10 | 3 | 1.7 → **1.4** | 0 | nothing |
| 57 | Make a second Administrator | 6 | 1 | 1.3 | 0 | nothing |
| 58 | Take one Agent away from a teammate | 4 | 1 | 1 | 0 | nothing |
| 59 | See what one teammate did this week | 6 | 1 | 1.2 | 0 | nothing |
| 60 | Put several old chats away | 5 | 1 | 1.1 | 0 | nothing |

Task 55 is the costliest, and the only one where a person carries something: a file an Agent made in a chat goes on a card by way of the computer's own folder. The other nine have no step to take away without something new.

Tasks 46, 49, 52 and 56 are shorter with #5288, measured on its own build, three runs: Kanban and Whiteboards no longer load the whole app from a Plan board. The wait for Kanban itself fell by 0.2 to 0.4 s, and the whole tasks by 0.1 to 0.3 s, because a Task pressed on it straight after opens about 0.1 s later. Tasks 53 to 55, which do not take that way, came out 0.1 s apart either way, and 55 once 0.5 s slower: that is how much these walks vary by themselves.

Run it again: `node lab/measure/sixth.mjs`.

### The seventh ten: going back to what was said, made or put away

In the same Company, on `main` at `124ab3b83`, three runs from a clean start. The chat of tasks 61 and 62 has some 35 questions and answers, as one has after two or three weeks.

| | Task | Presses | Page changes | Waiting, s | Typed again | What it costs |
|---|---|---|---|---|---|---|
| 61 | Find a sentence in a long chat, and read it there | 17 → **2** | 1 | 1.2 → 1.3 | 0 | nothing (#5301). Before: the search box showed the sentence, then opened the chat at its end, 15 screens after it |
| 62 | From a file in the Library to the place it was made | 18 → **4** | 2 | 2.5 | 0 | nothing (#5301). Before: "Go to the conversation" opened its end, 14 screens after the file |
| 63 | Find a chat marked Done last week | 5 → **2** | 2 → **1** | 2.2 → **0.8** | 0 | nothing (#5306). Before: the search box said "Nothing matches", for its name and for its words |
| 64 | Bring back a Plan card put away last week | 6 → **3** | 1 | 1.5 → **0.7** | 0 | nothing (#5306). Before: its board, and that it was put away |
| 65 | Bring back a Task put away last week | 3 | 1 | 1.3 | 0 | nothing, since #5282 |
| 66 | Send a result back with what to change | 4 | 1 | 1.1 | 0 | nothing |
| 67 | Run a Routine now, and read what it made | 4 | 1 | 1.1 | 0 | nothing |
| 68 | Ask about a file from the computer | 5 | 1 | 2.0 | 0 | nothing |
| 69 | Ask again after an answer failed | 3 | 1 | 0.9 | 0 | nothing |
| 70 | Take back a chat put away by mistake | 1 | 0 | 0.2 → **0** | 0 | nothing (#5298). Before: six seconds to find the notice and reach its button; Ctrl+Z did nothing |

Tasks 61 and 62 were the costliest of all seventy. A screen gone back through is counted as one press. Task 4 did not show it, because its chat fits on one screen: a fault of my own walk. A Team chat already opens at the sentence (#5082), so a private one can too. In 63 and 64 two of the presses are the look in the search box that finds nothing.

Run it again: `node lab/measure/seventh.mjs`.

### The eighth ten: work taken out of gtmworks, and work brought in

An answer is rarely finished here: it goes into an email, a document or a sheet, and briefs come from one. Three runs, each from a clean start, before the change and after it. The presses are few; the cost is what is left to put right after the paste, so it is the last column. The other place is a plain white page, as an email or a document is.

| | Task | Presses | Page changes | Waiting, s | What is left to put right by hand |
|---|---|---|---|---|---|
| 71 | Put an answer into an email (its Copy) | 3 | 1 | 0.6 | 17 marks (`**`, `##`, `\|`), and the headings, lists and table to make again → **nothing** |
| 72 | Put part of an answer into an email (selected) | 4 | 1 | 0.7 | 92% of the words cannot be read, near white on white → **nothing** |
| 73 | Put a whole answer into a document (selected) | 4 | 1 | 0.9 | 85% of the words cannot be read, on a black block, with the table's icon as large as the page and the word "Copy" of a button → **nothing** |
| 74 | Put an answer's table into a document (its Copy) | 3 | 1 | 0.5 → 0.4 | the table: its columns run together as words → **nothing** |
| 75 | Put a file an Agent wrote into a document (its Copy) | 5 | 1 | 1.2 → 1.3 | the same 17 marks → **nothing** |
| 76 | Put a Task's description into an email (selected) | 4 | 0 | 0.5 | black blocks, 31% of the words cannot be read, the heading and the lists gone → **nothing** |
| 77 | Put a Plan card's description into an email (selected) | 3 | 0 | 0.2 → 0.3 | a black block, and the heading gone → **nothing** |
| 78 | Bring a brief from a document into a chat | 3 | 1 | 0.4 | 2 addresses lost and nothing said, so the Agent never sees them; 5 list marks → **nothing**; a heading is a line of its own, as a message is plain words |
| 79 | Bring a brief from a document into a Plan card | 3 | 0 | 0 | 2 addresses, 2 headings, 5 list marks → **nothing** |
| 80 | Bring a brief from a document into a new Task | 3 | 0 | 0.2 | 2 addresses, 2 headings, 5 list marks → **nothing** |

Tasks 71 to 77 are #5309, merged. Tasks 78 to 80 are #5313, merged: a brief pasted in [a Task](looks/brought-in/task.png), and an outline on [a whiteboard's node](looks/brought-in/whiteboard.png), which was a flat row of nodes before. The three pastes [before](looks/copied-out/before.png) and [now](looks/copied-out/after.png). The cause was shared: a copy carried the dark page's colours and icons, or the Markdown marks alone.

A fault of my own walk, put right: the first table said the same of task 77 as of 76, because the walk had pasted what it copied in 76. It now fails when nothing new was copied, and both tasks were measured again on `main`.

Run it again: `node lab/measure/eighth.mjs`.

### The ninth ten: the same work in a Company with a year in it

The demo Company is nearly empty, and an install is not after a year. `lab/measure/year.mjs` puts an invented year in it: 480 private chats (360 marked Done), one of 600 messages, a Team chat of 1,200, 380 Tasks on the Kanban board (340 of them finished), 1,220 Plan cards on 11 boards, one of them with 420, and 6,000 lines of the log. Three runs, each from a clean start.

| | Task | Presses | Page changes | Waiting, s | To remember or copy |
|---|---|---|---|---|---|
| 81 | Open a Task on a board of 380 and write under it | 5 | 2 | 3.4 → **2.2** (1.4 on the empty board) | nothing |
| 82 | Go through four Tasks, one after the other | 8 | 0 | 3.1 → **2.3** | nothing |
| 83 | Move a Task to another column | 1 | 0 | 1.6 → **1.1** | nothing |
| 84 | Finish a Task, from the board | 3 | 0 | 1.2 → **0.8** (0.6 on the empty board) | nothing |
| 85 | Find a finished Task on the board by a word | 2 | 0 | 0.8 → 0.7 | nothing |
| 86 | Open a card on a Plan board of 420 and tick a step | 3 | 2 | 0.7 | nothing |
| 87 | Move a card to another list of that board | 1 | 0 | 1.1 → **0.7** | nothing |
| 88 | Find a card on that board by a word | 1 | 1 | 0.2 | nothing |
| 89 | Go on in a chat of 600 messages | 2 | 1 | 0.7 → 0.9 | nothing |
| 90 | Answer in a Team chat of 1,200 messages | 2 | 1 | 0.5 → 0.6 | nothing |

**Now** is #5320, merged: only the tiles in sight are laid out. The chats (89, 90) were not touched, and their difference is noise.

One of the three walks of task 81 failed: Escape, pressed right after a comment was sent, did not close the Task. It was not #5320: on `main` the comment's box goes off while it is sent, so for a moment the keyboard is nowhere. Looked at closely, the same moment also loses words: "and more words" typed right after Enter became "more words", and "e words" on a connection of 250 ms, where the comment itself showed only after 0.56 s. Since #5327 it shows in about 0.1 s on either connection and every word is kept.

**What was wrong in the baseline.** The chats hold: they draw 50 messages at a time. The Kanban board does not: every finished Task of the year is drawn in full, seen or not, so opening one Task goes from 0.3 s to 1.3, and a carried one moves about 15 times a second.

Before it, the same daily acts were tried with the connection cut in the middle (a message, an answer on its way, a new Task, a comment, a step, a Task finished, a Plan card's name, comment and move, a whiteboard). Nothing typed was lost, each said what happened, and an answer missed for 40 seconds was there 0.2 s after the connection came back. Nothing to repair, so it has no table.

Run it: `node lab/measure/year.mjs && node lab/measure/ninth.mjs`, after `up.sh` and `team.sh`.

### The twenty-fourth ten: gtmworks in half of the screen

Somebody who works all day with an email or a sheet on one half of the screen and gtmworks on the other. Two windows, with a mouse and a keyboard, never a finger: 960x940 (half of a 1920 screen) and 720x790 (half of a 1440 one, where the app draws its narrow form). Baseline, on `main` at `b7dae6c87`, in the Company with a year of work.

| | Task | Presses at 1440 | at 960 | at 720 | Page changes | Waiting at 960, s | What goes wrong in half of the screen |
|---|---|---|---|---|---|---|---|
| 231 | Ask an Agent for a text and copy it out | 3 | 3 | 5 | 2 | 1.3 | nothing |
| 232 | To another Agent's chat and back, twice | 4 | 4 | 5 | 4 | 1.0 | nothing (at 720 the search box is the short way: 9 letters) |
| 233 | Read an Agent's file beside its chat, and ask for a change | 3 | **5** | **5** | 0 | 0.9 | The file covers the chat and its message box: it is closed to write, and opened again to see what changed |
| 234 | Find a Task, read it, comment, pass it | 7 | 7 | 7 | 1 | 1.0 | nothing |
| 235 | Move a Task two columns to the right | 1 | 1 | **4** | 0 | 1.6 (**4.7** at 720) | **At 720 the board never moves under a carried Task**: held at the edge it stays, and the Task goes back without a word ([picture](looks/half-screen/card-held-at-the-edge.png)) |
| 236 | A Plan card: tick a step, set a date, the next card | 7 | 7 | **9** | 3 | 1.7 | At 720 the Save of the Dates box is under its edge |
| 237 | Carry a Plan card to a list out of sight | 1 | 1 | 1 | 0 | 1.6 | nothing |
| 238 | Answer the first two waiting in the Inbox | 6 | 7 | 7 | 1 | 1.3 | The open Task covers the whole list |
| 239 | Find words an Agent said last week | 2 | 2 | 2 | 1 | 0.5 | nothing |
| 240 | Change a Routine's time, and an Agent's instructions | 14 | 14 | 15 | 4 | 2.2 | "Change time" opens its fields under the edge of the window, at 1440 too, with the cursor nowhere: a press that seems to do nothing |

What holds: every page fits at both widths with no sideways scroll; chats keep their place and a half-written comment lives through 960, 720, 1440 and back; a Plan board moves under a carried card at both widths; the search box is two presses everywhere. One narrow window costs almost nothing here, which I did not expect.

To be mended without asking: 235, 236 and 240. 233 is a look, asked as question 14 below. 238 I leave: folding the side panel once gives the list back.

Not judged: a trackpad's swipe, a finger, Firefox and Safari. Run it: `W=960 node lab/measure/twentyfourth.mjs`, and `W=720`.

### The twenty-third ten: a new client begins

An agency takes on a small roastery that sells by post. What the client sent is on the computer: a brief, a price list, a page on how they sound, a logo. In one week the Agents must know this client as well as they know the rest. Baseline, on `main` at `b7dae6c87`, in the Company with a year of work; two clean runs with the same presses in each.

| | Task | Presses | Page changes | Waiting, s | Written again | What a person carries, or goes wrong |
|---|---|---|---|---|---|---|
| 221 | Tell every Agent who the client is and how it sounds | 5 | 1 | 0.9 | 0 | The client's voice goes into Company knowledge, which every Agent follows in all its work, the other clients' too |
| 221b | The same as a business line | 4 | 0 | 0.4 | 20 letters | A line takes one short sentence here; its voice, prices and rules only an Agent can write |
| 222 | Give one Agent the price list and the brief, and ask what only they answer | 9 | 5 | 2.2 | 0 | Nothing says whether the Agent has read them |
| 223 | Start a project for the client, write its idea, and a chat in it | **15** | 6 | **4.4** | **67 letters** | The picker says "No folders here." and not where one is made; and the client is described a second time |
| 224 | The next day: the project's last chat, and the file the Agent put there | 6 | 1 | 1.1 | 0 | nothing |
| 225 | Teach a way of working from a good answer, and have a second Agent use it | 10 | 2 | 4.0 | **124 letters** | The answer is pasted for the second Agent, which then has a copy of its own |
| 226 | Correct a price wherever an Agent may read it | 10 | 4 | 2.7 | 2 letters | One has to remember in which places the price stands: the search box finds none of them |
| 227 | See what the Agents know about the client now | **15** | **7** | 3.7 | 0 | Six places, put together in the head; what a line's own page says is shown in none |
| 228 | The client's first weekly Routine, from a chat | 4 | 1 | 1.0 | 0 | The Routine does not run in the project |
| 229 | The client's Plan board from an older one, two teammates and an Agent on it | **17** | 3 | 2.7 | 20 letters | People are added one after the other |
| 230 | Give one Agent a tool by its address | 15 → **12** | 1 | 2.1 | 23 letters → **0** | With #5476 nothing goes wrong. Before: **Test empties the token's box, so Add then refuses: a red empty box, and the secret fetched and pasted a second time** ([picture](looks/own-tool/before.png)) |

What holds: the project keeps its last chat, and the Agent's file opens beside it; Company knowledge says who reads it and from when; teaching an Agent from a good answer is three presses; "Connect apps" from a chat arrives with that chat's Agent ticked.

What can be mended without anything new: the token (230), what the empty picker says (223), and two sentences in what the Agents are told. An Agent is told to read a business line's own page "before you work on a card of a line", so a mail written for the line in a chat need not follow the line's rules; and it is told how to hand files out, never that the files people gave it to keep are in its own folder (222). What a real model does with either sentence cannot be tried here, where the Engine has no model.

Left, because each needs something new: a line's own page read and written by a person (221, 227), a Skill given to another Agent (225), a folder made where the project is started (223), a Routine that runs in a project (228), one search over what the Agents read (226).

Run it: `node lab/measure/client/reset.mjs`, then `node lab/measure/twentythird.mjs`, after `up.sh`, `team.sh` and `year.mjs`; the head of the script has the order.

### The twenty-second ten: four clients in one day

An agency, or an owner with several businesses, works in four Companies: a morning look at each, a chat in one and a Task in another, a link in a mail that leads to a third, a teammate or an Agent that has to be in two. Baseline, on `main` at `b7dae6c87`; two clean runs with the same presses in each, the waiting as a range.

| | Task | Presses | Page changes | Waiting, s | Written again | What a person carries, or goes wrong |
|---|---|---|---|---|---|---|
| 211 | See which Company has something waiting, and open the first of it | **9** | 5 | 2.0–2.8 | 0 | Each Company is visited in turn and its counts kept in the head |
| 212 | From a chat in one Company to a chat in another by its name, and back | 6 | 4 | 1.7–2.2 | 0 | nothing: the same place in the chat, the same half-written words |
| 213 | Answer what waits in two Companies | 9 | 4 | 2.3–2.7 | 0 | nothing |
| 214 | One client's answer as the start for another client's Agent | 6 | 3 | 1.2–1.6 | 0 | The answer, on the clipboard |
| 215 | An Agent of another Company asks while one works in this one | 7 | 3–4 | 2.0–2.1 | 0 | Nothing here says it asked |
| 216 | A mail's link to another Company's card: answer it, go on where one was | 4 | 0 | 0.7–0.8 | 0 | nothing |
| 217 | Two Companies in two of the browser's tabs | 1 | 0 | 0.2 | 0 | **The two tabs cannot be told apart, nor the two pages: the name stands nowhere** → each tab has its Company's name; the page itself waits for question 11 |
| 218 | Bring a teammate into a second Company | 6 | 2 | 1.0–1.2 | 0 | **The form does not say which Company they are joining** → nothing |
| 219 | Give a second Company an Agent like one in the first | **11** | 3 | 1.5–1.7 | 0 | A file is saved and found again; the box does not say which Company the Agent goes to → the box says it |
| 220 | Find last week's words, the client forgotten | **10** | 3 | 2.1–2.3 | **16 letters** | Which Companies are already looked through |

What holds: nothing of one Company was ever on another's screen, frame by frame over four changes; words, scroll, tabs and boards are there on coming back; a change of Company takes 0.2 s, hardly more than a change of chat.

What does not: **the screen does not say whose it is.** The rail has the Company's first letter, and two of these four begin with the same one; the top bar, the browser's tab and the forms that add somebody or something say no name. So a teammate can be given another client's work, and nothing on the screen would have said so. The name in the browser's tab and in the forms is a repair, and does not wait. The name in the top bar, and a number on Chats when an Agent there has asked something, change how a familiar screen looks: they are questions 11 and 12. What the notifications say is question 13.

Left, because each needs something new: the counts of every Company beside its name (211), an Agent sent straight to another Company one administers (219). Searching all of one's Companies at once (220) is not suggested: it would put one client's words on another client's screen.

Run it: `lab/measure/companies/prepare.sh <repository>`, then `node lab/measure/twentysecond.mjs`, after `up.sh`, `team.sh` and `year.mjs`; `lab/measure/companies/restore.sh` puts the demo's Companies back.

### The twenty-first ten: a text worked on until it is final

A marketer and an Agent work on one email in one chat: three versions, a sentence corrected by a teammate, an Arabic one, a caption that must fit, and at last the final text where the team finds it. In a Company with a year of work. Baseline, on `main` at `4083b480b` with #5440 and #5443; two clean runs with the same presses in each.

| | Task | Presses | Page changes | Waiting, s | Written again | What a person carries |
|---|---|---|---|---|---|---|
| 201 | Change two words of the draft by hand, and go on from it | **9** | 0 | 0.3 | 0 | The whole email is copied into a box 200 px high, two words are looked for in it, and all of it is sent back, the Agent's opening and closing lines too |
| 202 | Take the opening of the second version and the rest of the third | 1 | 0 | 0.2 | 0 | Which paragraph came from where is checked by eye |
| 203 | See what changed between the second version and the third | 2 | 0 | 0 | 0 | One version is held in the head while the other is read: nothing marks a change |
| 203b | The same, the two side by side | **6** | 1 | 2.0 | 0 | Still by eye, and a second chat stays in the list |
| 204 | Go back to the first version and go on from it | 1 | 0 | 0.3 | 0 | nothing |
| 205 | One paragraph shorter, the whole text with it | 1 | 0 | 0.3 | 0 | nothing |
| 206 | A teammate corrects one sentence, and it is taken over | **7** | 2 | 1.2 | 0 | The chat is private, so the text goes to a Task and the teammate is told by hand |
| 207 | Read the text in Arabic beside the English | 1 | 0 | 0.2 | 0 | nothing |
| 208 | How long is this caption | 1 | 0 | 0.2 | 0 | nothing (the Agent counts) |
| 209 | Put the final text on its Task in place of the old draft | **10** | 1 | 1.1 | 0 | The text is carried across by hand: the Agent has no way to do it (question 10) |
| 210 | Have the Agent write so from now on, and check it in a new chat | 3 | 2 | 1.1 | 0 | It holds for this Agent only |
| 210b | The same rule for every Agent | 4 | 1 | 0.8 | 43 letters | The rule is written a second time, in Settings |

Six of the ten are one or two presses, because the Agent is asked. The test Engine answers from a script, so whether a real model keeps the other paragraphs as they were, counts right and keeps the rule is not judged here. The dear ones, 201, 203, 206 and 209, have one cause between them: the text is an answer in a chat, which nobody can edit where it stands or set against another. That is something new, so it is kept for a round of ideas, not mended here. One thing was simply broken: **a text the Agent hands over under a name, as `email.md`, opened as its raw signs instead of as a text**, though a file of the same name is drawn.

Run it: `node lab/measure/year.mjs && node lab/measure/twentyfirst.mjs`, after `up.sh` and `team.sh`.

### The twentieth ten: the weekly meeting

The team sits round one screen for half an hour: whose cards, what was decided, who takes it, what is late, what the Agents made of last week's, and at the end a message that tells everybody. Every wait is watched by four people, and what is not written in the room is written again afterwards. In a Company with a year of work: a board of 420 cards, twelve boards, sixteen Agents. Baseline, on `main` at `4083b480b` with #5440 and #5443; two clean runs with the same presses in each.

| | Task | Presses | Page changes | Waiting, s | Written again | What goes wrong |
|---|---|---|---|---|---|---|
| 191 | Show each teammate's cards in turn on the board | 5 | 0 | 0.6 | 0 | nothing |
| 192 | Go through five cards, each open long enough to read | 5 | 5 | 0.6 | 0 | nothing |
| 193 | Write what was decided on the open card and go on (three cards) | **15** → **12** | 3 | 1.0 → **0.6** | 0 | The key that goes to the next card is typed into the comment just sent; an empty spot of the card is pressed first, each time → nothing |
| 194 | Give the open card to somebody else, for Thursday next week | 7 | 0 | 0.9 → 0.7 | 0 | The Members box opens with the keyboard on its ×, and once it closes the card's keys are dead → nothing |
| 195 | A new card with who, when and a label | 7 → **6** | 2 | 1.3 → **0.9** | 0 | `@jonah` with one more word after it is left in the title, and nobody is on the card → nothing |
| 196 | Everything that is late, on all boards | 6 | 2 | 2.0 → 1.7 | 0 | The due-date choices stand above their words, in the middle of the box; Escape does not close it → nothing |
| 197a | "What came of that?": from a card to the Agent's answer on it | 4 | 3 | 1.2 | 0 | nothing |
| 197b | The same, for a card that was handed to an Agent in a chat | 3 | 2 | 1.0 | **30 letters** | The card does not say in which chat it went on |
| 198 | Turn a decision into a Task for an Agent, and leave on the card where it is | **13** | 3 | **4.5** | **53 letters** | The title is written a second time, and the Task's address carried back by hand |
| 199 | The Numbers against the month before, and which Agent | 4 | 2 | 1.2 | 0 | nothing |
| 200 | Tell the team what was decided, with the way to each card | 18 | 0 | 1.5 → 1.2 | 94 letters → **0** | A copied card is a bare address, so each name is read and written beside it; and the address opened the board alone, outside gtmworks → nothing |

What can be mended without anything new: the copied card (200), the keyboard that does not come back to the card or the board (193, 194, 200), and four small faults met on the way (the due-date choices, Escape there, `@jonah`, and a "Comments" button whose first press hides the comments one was looking for). 197b and 198 need something new, a card that knows the chat or the Task its work went on in, and are kept for a round of ideas.

Measuring 193 again found an older fault under the new speed: whoever went to the next card before the comment's answer had landed saw "…" in place of that card's comments, for good. It is repaired in the same change (#5455).

The filter of Company views on the Plan board (#5456): three rules left from an older drawing pulled its due dates apart. They stand on lines again, as the boards above them do. A repair, so it did not wait.

| Before | After |
|---|---|
| ![before](looks/views-filter/before.png) | ![after](looks/views-filter/after.png) |

Run it: `node lab/measure/year.mjs && node lab/measure/twentieth.mjs`, after `up.sh` and `team.sh`.

### The nineteenth ten: from one place to the next

Eighteen tens have looked at what a task takes. This one looks at the step between two of them, which a person makes a hundred times a day: open gtmworks, go to another chat, to a board, back. In a Company with a year of work and sixteen Agents; "a modest laptop" is this machine four times slower, with the server 100 ms away and 20 Mbit/s between them, which is nearer to what a person has than this machine beside its own server. From the press until what one went for is drawn; for a chat, until a letter pressed is in the message box. The middle of three goes.

| | Task | Before, this machine | Before, a modest laptop | Now, this machine | Now, a modest laptop |
|---|---|---|---|---|---|
| 181 | Open gtmworks in the morning, until a letter can be written | 1.2 s | **4.1 s** | 1.1 s | **3.3 s** |
| 182 | Go to another chat of the side panel | 0.6 s | **2.3 s** | 0.7 s | **1.8 s** |
| 183 | Back to a chat of 600 messages, by its tab | 0.7 s | **2.5 s** | 0.6 s | **2.1 s** |
| 184 | From a chat to the Kanban board of 380 Tasks | 0.5 s | 1.7 s | 0.4 s | **1.3 s** |
| 185 | Open a Task of that board and read it | 0.3 s | 1.3 s | 0.1 s | **0.9 s** |
| 186 | From a chat to the Plan board of 420 cards | 0.6 s | **2.2 s** | 0.6 s | **1.9 s** |
| 187 | From the Plan board to the Inbox | 0.4 s | 1.1 s | 0.3 s | 1.1 s |
| 188 | From the Agents to one Agent | 0.2 s | 0.5 s | 0.2 s | 0.5 s |
| 189 | From a chat to the Numbers | 0.4 s | 1.9 s | 0.4 s | 1.7 s |
| 190 | Open a chat by its name in the search box | 1.7 s | **4.2 s** | 1.4 s | **3.3 s** |

Before: one run at `918f5a9d0` with #5416's change. Seconds under a tenth are noise. The chats come first: they are where a person goes most, and 182, 183 and 190 are the same step.

Now: the middle of two runs of three goes each, on `main` at `4083b480b` with #5440 and #5443. What took the time off is #5410, #5416 and #5440: the living faces, the rules that ask the whole page, and a long chat's dates. Two leads led nowhere, and are written down under "Left": drawing less of the side panel, and reading a chat before Enter in the search box. In 190 most of what is left is the ten letters typed.

Run it: `node lab/measure/year.mjs && node lab/measure/nineteenth.mjs`, after `up.sh` and `team.sh`.

### The eighteenth ten: the browser's own tools

People do not only press what a page shows. They keep five browser tabs open, type a chat's name in the address bar, hold Ctrl to open three things side by side, press Ctrl+P to send something to a client, press F5, press Back. Here each of these was tried on gtmworks, in a Company with a year of work. None did what it does elsewhere.

| | Task | Before | What it cost them | Now |
|---|---|---|---|---|
| 171 | Find the Plan board among five browser tabs | Five tabs all called "gtmworks" (the Inbox alone names itself) | Up to 5 presses, 3 in the middle, each time | Each tab named by what is in it: 1 press |
| 172 | Go back to a chat of this morning by its name, in the address bar | Every page in the browser's history, and every bookmark, is called "gtmworks" | Not possible | Every page kept under its own name: typed, and there |
| 173 | Open three Plan cards beside each other in browser tabs (Ctrl+click) | The first press takes the board away and opens the card in its place | Not possible with a press: 6 for each card, by its address | Three tabs, the board still there: 1 press for each |
| 174 | Save a chat as a PDF, for a client | One page, cut where the screen ends, pale grey on white, with the side panel and its 480 chats round it | Copy it all into a document by hand | All of the chat that is open, on as many sheets as it takes, dark on white: Ctrl+P |
| 175 | Print the Numbers for Monday's meeting | One page: the first two rows of figures, no chart, no campaigns | Pictures of the screen | Every row, the charts and the campaigns: Ctrl+P |
| 176 | Print a Task and what was said on it | One page: the board under it, the Task cut | Copy it by hand | The Task alone, with all that was said on it: Ctrl+P |
| 177 | Print a Plan card, for a supplier | The card, with the app round it, cut at the screen's end | Copy it by hand | The card alone, whole: Ctrl+P |
| 178 | Load the Kanban board again with a word in its search | 56 Tasks, then all 380: the word is gone | Written again | The word is still there, and so is the list it narrowed |
| 179 | From a search on the Kanban board to a chat, and Back | The same | Written again | The word is still there, and so is the list it narrowed |
| 180 | Load the list of all conversations again with a word in its search | 13 rows, then all: the word is gone (Back keeps it) | Written again | The word is still there, and so is the list it narrowed |

Before: one run at `918f5a9d0` with #5416's change, which touches none of this. Found sound on the way: at 150 % zoom every page fits and nothing is cut; a link sent to somebody who is signed out comes back to its place after the sign-in, for a chat, a Task, a card and a setting; Ctrl+click opens a browser tab for a chat, an Agent and a row of the Inbox; on the Plan board the filter is in the address and lives through F5.

Run it: `node lab/measure/year.mjs && node lab/measure/eighteenth.mjs`, after `up.sh` and `team.sh`.

### The seventeenth ten: what the hand feels, on a modest laptop

The sixteen tens above count presses and waits. This one counts what is felt between them: how long a letter takes to be on the screen, how many frames a second follow the pointer, a scroll or a carried card (60 is smooth, under 30 is seen as jerks), and how much of one processor's core the page takes meanwhile, which is heat, fan and battery. In a Company with a year of work and sixteen Agents, at this machine's speed and at a quarter of it.

| | Task | Before, at full speed | Before, four times slower | Now, at full speed | Now, four times slower |
|---|---|---|---|---|---|
| 161 | Write a message in a private chat | 40 ms, 31 % | 96 ms, 88 % | 40 ms, 21 % | **56 ms, 55 %** |
| 162 | Write a message in the Team chat of 1,200 | 48 ms, 41 % | 120 ms, 97 % | 32 ms, 22 % | **72 ms, 70 %** |
| 163 | Write while the Agent’s answer is being written | 48 ms, 42 % | 120 ms, 98 % | 40 ms, 26 % | **80 ms, 79 %** |
| 164 | Look for something: ten letters in the search box | 48 ms, 32 % | 128 ms, 88 % | 40 ms, 18 % | **80 ms, 53 %** |
| 165 | Move the pointer about the page | 48 frames/s, 72 % | 10 frames/s, 99 % | 56 frames/s, 34 % | **46 frames/s, 69 %** |
| 166 | Scroll a chat of 600 messages | 45 frames/s, 85 % | 11 frames/s, 98 % | 56 frames/s, 66 % | 18 frames/s, 97 %; with #5443 half as many again |
| 167 | Carry a Task on the Kanban board | 58 frames/s, 76 % | 16 frames/s, 99 % | 59 frames/s, 38 % | **53 frames/s, 83 %** |
| 168 | Carry a card on the Plan board | 58 frames/s, 31 % | 48 frames/s, 77 % | 57 frames/s, 37 % | 47 frames/s, 79 % |
| 169 | Go across the Plan board and back | 60 frames/s, 14 % | 57 frames/s, 51 % | 60 frames/s, 14 % | 57 frames/s, 49 % |
| 170 | Leave a chat open and read | 14 % | 53 % | 4 % | **13 %** |

Now: with #5410 and #5416, both merged (168 and 169 measured with #5410 alone; neither is touched by the second), and 167 with #5429.

Before: one run at `cf607d17c` with #5394's change, which touches none of this. **One cause for most of it: the Agents' living faces.** Thirty-three are on screen here (the list of Agents, and their strip on the right). Their look costs nearly nothing; how they move does. Each breath's end wakes the page, blinks and glances wake it at scattered moments, 66 eyes and highlights set out toward the pointer sixteen times a second, and every frame the page draws for any reason styles each moving part of all thirty-three again. A page left open and read takes 13 % of a core all day, and nearly half of a slower one. Without them it takes none. In #5410 the small faces of Agents that do nothing hold still while the hand types, points or scrolls, and at rest they wake the page together, on one beat.

**The second: rules that ask the whole page what is inside it** (#5407). Some thirty-five stylesheet rules, and a Tailwind plugin nobody used, made each letter typed and each word of an answer style the whole side panel again: 11 to 12 ms each on the slower laptop, about 1 ms with #5416.

**The third: a carried Task** (#5415). The library that carried it drew the board again as the Task went, and five stylesheet rules of the form "any element after another" made the browser style the whole board again as a Task was picked up and let go. Carried by a small piece of our own, with those rules written another way: 37 to 53 frames a second on the slower laptop, both builds beside each other, and the halt as the Task is picked up from 272 ms to 134.

**The fourth: a long chat's scroll** (#5441). Two things went on moving with the page: the large face in the details panel, and the rail's marks, which grew and shrank as each prompt came into view. Whatever moves by itself makes the browser draw all that comes after it again in layers, at every frame. The large face now holds still under a scroll and the marks change size at once: 22 to 31 frames a second with the processor four times slower, three pairs of runs beside each other. (18 in the table is the same page measured with this page's own ruler on a busier day; compare only within one line.) The other small faces' many layers are what is left: without any face it is 47.

A tab left open all day is sound: 96 changes of page take the memory from 22 to 26 MB, and the page's elements do not grow.

Run it: `node lab/measure/year.mjs && node lab/measure/seventeenth.mjs`, after `up.sh` and `team.sh`; `FACES=off` takes the faces off, to see what is left without them (32 to 56 ms a letter, 58 frames a second for the pointer, 21 for the scroll and 41 for the Task, slowed).

### The sixteenth ten: a day with files

A marketing day is mostly files: pictures, their schedule, the texts. An Agent made six pictures, a table and two texts in one chat, and three pictures in a Task that waits for its review; a teammate sent two in the Team chat. In a Company with a year of work.

| | Task | Presses | Page changes | Waiting, s | Written again | What goes wrong |
|---|---|---|---|---|---|---|
| 151 | Look through six pictures an Agent made, each large | 16 → **6** | 0 | 2.4 → **0.9** | 0 | each was closed and the next one scrolled to and opened → **an arrow key goes to the next** |
| 152 | Save one picture of the six on the computer | 2 | 0 | 0.4 | 0 | the picture itself had no Download, and the side panel lists it under a name cut short, the same for all six → **Download stands under the picture** |
| 153 | Look at two pictures a teammate sent in the Team chat | 4 → **3** | 0 | 0.2 → 0.9 | 0 | each opened in a new tab of the browser, outside gtmworks → **over the chat, the second an arrow key away**. The ruler does not see a new tab load, so its 0.2 s was too kind; the dialog's opening is what is counted now |
| 154 | Save a table from the Library | 4 → **2** | 1 → **0** | 1.2 → **0.6** | 0 | no Download for a table there, only Copy, so it was looked for again in its chat → **Download beside Copy** |
| 155 | Read three files of the Library, one after the other | 5 → **3** | 0 | 1.4 → **0.8** | 0 | each was closed before the next → **an arrow key** |
| 156 | Show an Agent two pictures from the computer, and ask which | 4 | 0 | 0.6 | 0 | nothing |
| 157 | Give an Agent a Task with a file to work from | 7 | 0 | 2.2 | 0 | a Task given to an Agent starts at once, so the file comes too late: choose no Agent, add the file, then choose one (question 8) |
| 158 | Look at the three pictures of a Task, and pass its review | 8 → **6** | 0 | 1.1 → 1.4 | 0 | each opened in a new tab of the browser, three tabs to come back from and close → **over the Task** |
| 159 | Show a teammate a picture an Agent made, in the Team chat | 6 | 1 | 1.8 | 0 | saved on the computer and found there again (an idea for a later round) |
| 160 | Ask for a change to one picture of the six | 3 | 0 | 0.2 | 14 letters | nothing: "@" finds the picture by its name |

Before: two clean runs with the same presses in each, on `main` at `5aaa77c1f` with #5392's change. **One cause for five of them:** a file opens in three different ways depending on where it stands, and none of them goes on to the next one: in a dialog with no Download (a picture in a reply), in a dialog with Copy alone (a text or a table in the Library), or in a new tab of the browser (a picture in a Task, and one a person sent). Now: two clean runs with [#5394](https://github.com/growthmora/gtmworks/pull/5394), where every file opens in the one dialog.

| | Before | With #5394 |
|---|---|---|
| A picture in a reply | ![before](looks/one-viewer/chat-before.png) | ![after](looks/one-viewer/chat-after.png) |
| A table in the Library | ![before](looks/one-viewer/library-before.png) | ![after](looks/one-viewer/library-after.png) |
| A picture in a Task | ![before: a tab of the browser](looks/one-viewer/task-before.png) | ![after](looks/one-viewer/task-after.png) |

Run it: `node lab/measure/year.mjs && node lab/measure/sixteenth.mjs`, after `up.sh` and `team.sh`.

### The fifteenth ten: one long piece of work, followed

The Agent is at work as each begins. What it costs to see how far it is, to put it right, to line up what comes next, to stop it, and to have it all done while one does something else. In a Company with a year of work.

| | Task | Presses | Page changes | Waiting, s | Written again | What goes wrong |
|---|---|---|---|---|---|---|
| 141 | See what the Agent has done so far, and what one step gave | 2 | 0 | 0.4 | 0 | nothing |
| 142 | Put it right while it works (Steer) | 1 | 0 | 0.4 | 0 | nothing |
| 143 | Stop it with a message waiting, and send it another way | 5 → **2** | 0 | 0.9 → **0.3** | 0 | the new message joined the stopped queue and was never sent, and three of the five presses were only to get it out → **it goes at once** |
| 144 | Leave three messages waiting, do something else, and have them all answered | 2 | 2 | 2.0 | 0 | none of the three has begun after 20 s, and the chat's tab says Finished (question 7) |
| 145 | Change the second of three waiting messages | 3 | 0 | 0.2 | 0 | nothing |
| 146 | Give the Agent a waiting message now | 3 | 0 | 0.7 | 0 | nothing |
| 147 | Ask a side question (/btw) while a long answer is written | 2 → **1** | 0 | 0.2 → 0 | 0 | its answer was drawn above the answer being written, out of sight → **under it, where one looks** |
| 148 | Write in the Team chat while a long answer is written | 2 → **1** | 0 | 0.3 → 0 | 0 | the message went above the answer being written, out of sight → **under it, with "It'll read this after the current reply"** |
| 149 | Stop the Agent in the Team chat, and send it another way | 2 | 0 | 2.0 | 0 | nothing |
| 150 | Start work with a second Agent, and read both answers | 4 | 3 | 0.8 | 0 | nothing |

Before: two clean runs with the same presses in each, on `main` at `9817c079b` with #5386 and #5388. Now: two clean runs with #5391 (143) and two with #5392 (147, 148). **Three causes for four of them:** a Stop holds back what one writes after it, too (143); the queue stands still while its chat is not the open page (144); and what one sends while an answer is written is drawn before that answer (147, 148).

Tasks 147 and 148, two seconds after Enter:

| | Before | With #5392 |
|---|---|---|
| A side question | ![before](looks/below-the-reply/side-before.png) | ![after](looks/below-the-reply/side-after.png) |
| A message in the Team chat | ![before](looks/below-the-reply/team-before.png) | ![after](looks/below-the-reply/team-after.png) |

Nothing new is drawn: a private chat already put a waiting message there, in the same words. Another Member's message sent meanwhile still shows only as its own turn begins, because the Engine tells nobody of it before.

Run it: `node lab/measure/year.mjs && node lab/measure/fifteenth.mjs`, after `up.sh` and `team.sh`.

### The fourteenth ten: something went wrong, and the work is to go on

An answer, a Task or a Routine failed because of the company's account with the model provider, and it was put right. What it costs to notice, to learn why and to have the work done after all. Presses from where the person stands to the result, in a Company with a year of work.

| | Task | Presses | Page changes | Waiting, s | Written again | What goes wrong |
|---|---|---|---|---|---|---|
| 131 | Put the account right after an answer failed, and have the answer | 3 | 2 | 1.1 | 0 | nothing: the line says why, links to the page that mends it, and Try again is there on return |
| 132 | The same in the chat left open, once a teammate put the account right | 4 → **1** | 0 | 0.8 → 0.5 | 96 letters → **0** | the line says why and offers nothing: the message is copied and sent again by hand |
| 133 | Have an answer that failed while one was on another page | 2 | 1 | 0.3 | 0 | its tab and its row said "Finished" on an answer that never came → **they say "No reply"** |
| 134 | Have the Agent answer in the Team chat after it did not | 4 → **1** | 0 | 0.8 → 0.4 | 96 letters → **0** | "Send your message again", and nothing to press |
| 135 | The same for a message with a file | 7 → **1** | 0 | 0.8 → 0.5 | 96 letters → **0** | and the file is found on the computer again |
| 136 | See why a Task stopped, put it right and let it go on | 8 → **4** | 2 | 1.8 → 0.9 | 0 | "Question from Content Designer" and an empty box, for a question nobody asked. Why is in the Worker log, and no page says where it is mended |
| 137 | Let three Tasks that the same cause stopped go on | 6 | 0 | 0.7 | 0 | one at a time |
| 138 | See why a Routine failed in the night, and run it again | 6 → **3** | 2 → 0 | 1.1 → 0.5 | 0 | no page says why, and none says where it is mended |
| 139 | Send what was written while the connection was gone | 1 | 1 | 0.9 | 0 | nothing: the words stayed in the box |
| 140 | Choose a smaller file after one was refused, and send | 4 | 1 | 0.7 | 0 | nothing: the line names the limit and the words stay |

Before: three clean runs with the same presses in each, on `main` at `99772651a` with #5375. Now: two clean runs with #5381 (132, 134, 135), two with #5386 (133) and two with #5384 (136 to 138), each against two runs of the build without it on the same day. **Three causes for seven of them:** a message the Agent did not answer has no Try again where the line says why, nor in the Team chat (132, 134, 135); a chat has five words for why an answer failed and a link to where it is mended, while a Task and a Routine have neither (136, 138); an answer that never came is called "Finished" (133).

**A correction.** The first baseline of 136 and 137 stood on a state I had made up: a Task stopped after two failures for want of credit. The pinned Engine never does that. Asked for real, with a model that refuses the call, it does one of two things, and both were worse on the screen than what I had measured:

- The key is refused, or there is no such model: it stops the Task at the **first** try. gtmworks took that for a question of the Agent's and showed every writer an empty answer box. Tasks 136 and 137 are measured on this state now; the presses came out the same, 8 and 6.
- No credit left, or a usage limit: it puts the Task back in Ready and tries it again every five minutes, for as long as that lasts. The board showed a Task waiting its turn like any other, and nothing said why it never began. Once the account is right it goes on by itself, so it costs no press, only the wondering.

What the Engine answers in each case is written down in `docs/engine-probes/stopped-work.md`, with the probe that asked it, in #5384.

| | Before | With #5384 |
|---|---|---|
| Stopped at the first try | ![before](looks/stopped-work/before-stopped.png) | ![after](looks/stopped-work/after-stopped.png) |
| Put back, no credit left | ![before](looks/stopped-work/before-held.png) | ![after](looks/stopped-work/after-held.png) |

The red tag on the tile is new in that place and drawn like the tag of a Task whose Agent stopped answering. It shows only while the provider refuses the Task. If it should look or read another way, say so and I change it.

Task 133 takes the same two presses, but nobody has to open the chat to learn that nothing was done:

| Before | With #5386 |
|---|---|
| ![before](looks/no-reply/before.png) | ![after](looks/no-reply/after.png) |

Such a chat stands under Waiting on you while it is unopened, and in Recent once it was opened. The Team chat's mark still says only that something in it is new.

Run it: `node lab/measure/year.mjs && node lab/measure/fourteenth.mjs`, after `up.sh` and `team.sh`.

### The thirteenth ten: hands on the keyboard

Everyday tasks by somebody who writes all day and does not want to take a hand off the keys: every press is a key, from the search box (Ctrl+K) to the result. "Past other things" is how many of those presses only carry the focus over what the person does not want. In a Company with a year of work.

| | Task | Presses | Past other things | Waiting, s | What goes wrong |
|---|---|---|---|---|---|
| 121 | Read on in the Activity log | 103 → **4** | 98 → **0** | 0.4 → 0.4 | PageDown moves nothing: the page just opened does not have the keyboard |
| 122 | Read on in an Agent's own page, opened by a click | 8 → **3** | 4 → **0** | 0.2 → 0.2 | the same, after a click too |
| 123 | Read a long answer from its start, from the message box | 33 → **4** | 28 → **0** | 0.7 → 0.6 | PageUp moves nothing |
| 124 | Open the first thing that waits in the Inbox | 34 → **4** | 30 → **0** | 0.4 → 0.3 | Tab begins at the menu, not at the page just opened |
| 125 | Open the third of all conversations | 114 → **17** | 110 → **13** | 0.6 → 0.5 | the same, and then through every chat of the side panel |
| 126 | Copy the answer just written | 8 | 6 | 0 | nothing |
| 127 | Open the first Task that waits for a review | 107 → **90** | 103 → **86** | 0.7 → 0.6 | Tab begins at the menu; then two stops at every Task before it |
| 128 | Pass a Task's review, found by its name | 7 | 1 | 0.8 | nothing |
| 129 | Answer an Agent's question | 4 | 2 | 0 | nothing |
| 130 | Tick a step on a Plan card, found by its name | 10 | 5 | 1.2 | nothing |

Before: three clean runs, within two presses of each other (128 was run once). Now: two clean runs with #5375, the same presses in both. **One cause for five of them:** a page that opens does not get the keyboard. What is read scrolls inside a box of the page, so the browser's own keys (PageDown, Space, the arrows) go to nothing until somebody clicks in it, and Tab starts again at the top of the app's menu.

Run it: `node lab/measure/year.mjs && node lab/measure/thirteenth.mjs`, after `up.sh` and `team.sh`.

### The twelfth ten: looked away in the middle, and back

A working day is interrupted all the time: part of the way through a long chat, a board or a page, somebody presses the tab of another chat to look something up, and then their way back. "Screens" is how many times they turn the wheel, a screen at a time, before what they were at is in sight again. In a Company with a year of work.

| | Task | Presses | Screens scrolled again | Waiting, s | What goes wrong |
|---|---|---|---|---|---|
| 111 | Read on in a long private chat after a look at another | 2 | 5 → **0** | 0.6 → 0.5 | the chat is at its end again |
| 112 | Read on in a Team chat after a look at another | 2 | 5 → **0** | 0.5 → 0.4 | the same |
| 113 | Go on from the card one was at, on a Plan board | 2 | 6 → **0** | 1.3 → 1.3 | the board is at its first list, and each list at its top |
| 114 | Go on from the Task one was at, on the Kanban board | 2 | 6 → **0** | 0.8 → 0.9 | the same |
| 115 | Look at three results of one search | 6 | 0 | 1.1 → 1.1 | the words are typed again for each result, 24 letters → **0** |
| 116 | Read on in a Plan card's comments | 3 | 2 | 1.4 | the board's tab closes the card that was open; it opens at its top |
| 117 | Read on in an Agent's own page | 2 | 1 → **0** | 0.5 → 0.6 | the page is at its top |
| 118 | Go on in a long page of Settings | 2 | 3 → **0** | 0.5 → 0.6 | the page is at its top |
| 119 | Go on in the list of all conversations | 2 | 2 → **0** | 0.7 → 0.7 | the list keeps its place only when a chat was opened from it |
| 120 | Write a message from what another chat says, in two looks | 3 | 3 → **0** | 0.8 → 0.7 | the chat read is at its end again at each look |

Three clean runs, the same presses and screens in each; the waiting is within what one run differs from the next. The chats (111, 112, 120) are measured with #5352, the boards (113, 114) with #5362, the long pages (117 to 119) with #5369, the search (115) with #5372. Found sound on the way: a whiteboard keeps its place and its size, a Task's window comes back with Back, a draft is kept, and the list of all conversations comes back as it was after one of its chats was opened.

### The eleventh ten: on an Arabic keyboard

Somebody who writes Arabic keeps the keyboard on Arabic. The names of Agents, teammates, boards and commands around them are mostly in Latin letters. A name typed as the keyboard stands (`@ؤخ` for `@co`) found nothing anywhere, so each one cost the word cleared, the keyboard changed, the word typed again and the keyboard changed back. A person's hands do this many times a day, and nothing on the screen says why the list is empty.

| | Task | Presses | Typed again | What went wrong |
|---|---|---|---|---|
| 101 | Call an Agent by its name in an Arabic message | 5 → **1** | 4 letters → **0** | nothing found; then "Arabic Copywriter" stands above "Copywriter", and Enter calls the wrong one |
| 102 | Call a teammate by their name in an Arabic message | 4 → **1** | 5 letters → **0** | nothing found |
| 103 | Start a command from the "/" list | 4 → **1** | 4 letters → **0** | nothing found |
| 104 | Go to a chat by its English name from the search box | 5 → **2** | 6 letters → **0** | nothing found |
| 105 | Go to a chat by its Arabic name, the keyboard on English | 5 → **2** | 3 letters → **0** | nothing found |
| 106 | Find a Task on the Kanban board by an English word | 4 → **1** | 10 letters → **0** | nothing found |
| 107 | Give a Plan card to a teammate by their name | 5 → **2** | 4 letters → **0** | nothing found |
| 108 | Go to another Plan board by its name | 4 → **1** | 6 letters → **0** | nothing found |
| 109 | Choose an Agent for a new Task by its first letters | 5 → **3** | 3 letters → **0** | the menu stays where it was |
| 110 | See the Plan board's keys | 4 → **1** | 0 | `؟` does nothing, though it is the Arabic keyboard's `?` |

Before → with #5337, three clean runs each, the same in each: 45 presses to 15, and 45 letters typed twice to none. The waiting is 0.1 s or less in all but 109 (0.6 s, now 0.5) and 105 (0.1 s, now 0.5: a Latin word may be in a message, so the box reads the messages before it takes the word for an Arabic name). Walked with them and found sound: every other key of the board and the app on an Arabic keyboard, an Arabic answer with a list and a table copied into an email (it carries its direction), and Arabic words found however they are written.

### The tenth ten: working while others work

The jobs before were done with the Agents and the other people quiet. In a working day they are not: an answer is being written while the last one is read, and a teammate has the same board open. Answers were written at 25 words a second, as a model writes. Three runs, each from a clean start.

| | Task | Presses | Page changes | Waiting, s | What goes wrong |
|---|---|---|---|---|---|
| 91 | Write under an answer read again higher up, in a private chat | 3 → **2** | 0 | 0.6 → 0.5 | the message sent, and its answer, are out of sight → **nothing** |
| 92 | The same, in a Team chat | 2 | 0 | 0.4 | nothing |
| 93 | Take one line out of an answer still being written, in a private chat | 3 → **1** | 0 | 0 | 133 to 268 letters taken in place of a line of about 45 → **the line** |
| 94 | The same, in a Team chat | 3 → **1** | 0 | 0 | nothing taken at all → **the line** |
| 95 | Use an earlier message's menu while an answer is written, in a private chat | 4 → **2** | 0 | 0.2 → 0.3 | the menu had moved from under the hand (two runs of three) → **nothing** |
| 96 | The same, in a Team chat | 4 → **2** | 0 | 0.2 | the menu had moved from under the hand → **nothing** |
| 97 | Write the next message while an answer is written | 1 | 0 | 0 | nothing |
| 98 | Put a Task in an empty column, let go in the space under it | 2 → **1** | 0 | 0.8 → 0.6 | it goes back where it was, and nothing says so → **nothing** |
| 99 | See on the board what a teammate just moved | 0 | 0 | 0.3 | nothing |
| 100 | Change a card's description while a teammate does | 2 | 0 | 0.4 | nothing: they are told, and the other's text is shown |

**What was wrong in the baseline.** Three causes. A chat follows its end while an answer is written, so the text slides under the hand of whoever is choosing words or reading a menu (93 to 96); the paragraph being written also lets go of the words chosen in it at each new word. A private chat leaves somebody who had scrolled up where they were when they send a message themselves (91), which a Team chat does not. And the Kanban board takes a Task only on a column's own box, which is short when the column is (98). **Now** is #5332 (91 to 96) and #5333 (98), measured on their own builds before they were sent.

Left as it is: when an answer ends, the line "is working" under the chat goes and the text moves down by its 24 px, so a hand drawing in that very moment still loses its line. Keeping the room free all the time would change how the screen looks.

Also tried and found sound: the sidebar's rows and a rename while chats work and finish; a carried Task, the New Task form and the assignee menu while a teammate changes the board; a reader who scrolled up while an answer is written; the words in the message box.

Run it: `node lab/measure/tenth.mjs`, after `up.sh` and `team.sh`.

## 3. What merged

| Pull request | What a person gains | Measured |
|---|---|---|
| [#5159](https://github.com/growthmora/gtmworks/pull/5159) (#5153) | In a new Plan card's title, `@` puts a person on the card and `#` a label, as it is typed. "No dates yet." opens the dates and Enter saves them. A list pasted into a checklist becomes an item for each line. | Task 5: 20 presses to 17 |
| [#5163](https://github.com/growthmora/gtmworks/pull/5163) (#5155) | A Routine opens on what it last made. "Ask about it" takes the result to a new chat with its Agent, quoted and not sent. | Task 7: 16 presses to 8, 33 letters typed again to none |
| [#5167](https://github.com/growthmora/gtmworks/pull/5167) (#5164) | An answer pasted as a new Task or a Plan card is a title and a description, not one crushed line. | Tasks 1 and 3: the advice is pasted, not retyped |
| [#5175](https://github.com/growthmora/gtmworks/pull/5175) (#5174) | The search box highlights the name that was typed, so Enter opens it, though messages that hold the word stand above it. The word is marked in those messages. | Task 11: 3 presses, however many messages hold the word |
| [#5181](https://github.com/growthmora/gtmworks/pull/5181) (#5170) | The Plan board answers beside an open card: one press opens another card, the board scrolls, and its buttons work. | Task 14: 37 presses to 32 |
| [#5184](https://github.com/growthmora/gtmworks/pull/5184) (#5176) | Letters typed in an open menu go to the row they name, in seven menus. Before, "n" typed there left the page for a new chat, with what was being filled in. | Task 12: 9 presses to 7 |
| [#5186](https://github.com/growthmora/gtmworks/pull/5186) (#5185) | A Task opens wherever it is pressed. Before, its age, comments, links, priority and progress swallowed the press: the middle of most Tasks. | every task that opens one |
| [#5191](https://github.com/growthmora/gtmworks/pull/5191) (#5189) | Asking to join a board: the Administrator's notification opens the request itself, and the asker's open page lets them work once approved. Before, it stayed read-only until they reloaded it. | 5 presses to 3 |
| [#5195](https://github.com/growthmora/gtmworks/pull/5195) (#5193) | A correction of my own #5175: a word in the middle of a Task's title no longer takes Enter from the message that was looked for. | Task 4, measured again, showed it |
| [#5199](https://github.com/growthmora/gtmworks/pull/5199) (#5197) | A paragraph pasted as a Task or a Plan card is titled by its first sentence, with the whole paragraph as its description. | Task 26: 13 presses to 9, 44 letters typed again to none |
| [#5201](https://github.com/growthmora/gtmworks/pull/5201) (#5200) | The Calendar opens on today's week, and a board's page no longer slides under its bar when a card is dragged past its foot. | Task 21: 6 presses to 5 |
| [#5208](https://github.com/growthmora/gtmworks/pull/5208) (#5205) | Ctrl+J opens Ask Lead with the cursor in its box, from a board too, and what is typed at once is kept. Before, "new numbers please" typed on Numbers left the page and ended as "mbers please" in another chat. A draft left in a box is no longer lost to words typed as it opens. | Task 30: 4 presses to 3 |
| [#5212](https://github.com/growthmora/gtmworks/pull/5212) (#5210) | New task, Edit tiles, a board's Orchestration settings and Connect apps come as soon as their code does, the first time they are opened. | from about 360 ms after the press to between 60 and 145 |
| [#5216](https://github.com/growthmora/gtmworks/pull/5216) (#5214) | Going through the Inbox: a Task that waits opens over the same page. After an answer, a pass or a move, Escape closes it and the next one has the keyboard, so Enter opens it. Before, each Task loaded the whole page again, and each act left the keyboard on nothing, on the board too. | Task 36: 2.2 s of waiting to 1.0; Enter and Escape alone take a person through the list |
| [#5219](https://github.com/growthmora/gtmworks/pull/5219) (#5218) | Copy board, Create board from template, a label's, an attachment's and a chat's name open with the old name chosen, so the new one is typed over it. Before, a copy came out as "Winter CampaignAutumn Campaign". | Task 40: 6 presses to 4 |
| [#5225](https://github.com/growthmora/gtmworks/pull/5225) (#5222) | A Routine half written is still there after a look at another page or a reload, and so are an Agent's memory note, a Skill, your note, your bio and the company's description. Before, all six were lost and nothing was said. | Task 37: 49 letters typed again to none |
| [#5233](https://github.com/growthmora/gtmworks/pull/5233) (#5230) | An Agent's settings and Numbers are drawn as their code arrives, not 0.3 s after it. | the first time each is opened |
| [#5234](https://github.com/growthmora/gtmworks/pull/5234) (#5231) | What is added or moved on a Plan board while the connection is gone stays on it, and is saved once it is back. Before, a new card's words went without a sound. | found with the connection cut at each act |
| [#5247](https://github.com/growthmora/gtmworks/pull/5247) (#5236) | A chat you open is ready to type in, and so is the box after you send. Before, the message typed after the first one of a new chat was lost, and an "n" in it opened another chat. | one press fewer for each chat opened. **My tables did not count it**: the walk put its words straight in the box. The fifth table counts it |
| [#5252](https://github.com/growthmora/gtmworks/pull/5252) (#5251) | When an Agent asks several things at once, an answer typed in the message box reaches it. Before, the answer waited in the queue behind the Agent, which waited for the answer, for up to an hour. Choices made on the card stay there while you look at another chat. | found on the fifth walk |
| [#5249](https://github.com/growthmora/gtmworks/pull/5249) (#5248) | The three Agents you used last always stay in sight in the side panel. Before, Agents not opened yet pushed them behind "N more", one press further away each time. |
| [#5257](https://github.com/growthmora/gtmworks/pull/5257) (#5254) | After Allow once, an answer picked, Regenerate or Stop, the cursor is in the message box. Before, the next words were lost. |
| [#5270](https://github.com/growthmora/gtmworks/pull/5270) (#5263) | In a chat, what is typed or pasted after a press on a reply, a copy, Back or a page load goes in the message box. Before, it was lost, and an "n" among the letters opened a new chat with the main Agent: "and shorter", written for one Agent, ended as "d shorter" for another. |
| [#5275](https://github.com/growthmora/gtmworks/pull/5275) (#5271) | Ctrl+Enter, or ⌘+Enter, saves in seventeen boxes of several lines where it did nothing: an Agent's instructions and memory, a Routine, a Task's completion summary, the reason a result is sent back, your note and more. A chat's options, where its model is changed, open in sight. | Task 48: 6 presses to 5 |
| [#5281](https://github.com/growthmora/gtmworks/pull/5281) (#5278) | A Task pressed just after another was closed opens, on the Kanban board and in Inbox. Before, a press made while the first window slid away was undone. | closing one and opening the next at once: 4 of 8 lost to none of 20 |
| [#5282](https://github.com/growthmora/gtmworks/pull/5282) (#5276) | The search box finds a Task by its title after it was archived, on every board, and says that it is archived. | Task 47: 6 presses to 2, 2 page changes to 1, 2.1 s to 1.0 |
| [#5294](https://github.com/growthmora/gtmworks/pull/5294) (#5289) | The first file, page or whiteboard opened beside a chat, and the form that makes a Plan card of a node, are drawn as their code arrives, not 0.3 s later. | a file 0.4 s to 0.15, a whiteboard 0.9 to 0.55, the form 0.37 to 0.1 |
| [#5288](https://github.com/growthmora/gtmworks/pull/5288) (#5284) | Kanban, Whiteboards and every other link out of a Plan board open without loading the whole app again, and Lead's chat stays open through it, with the question half written in it. An Agent's Run opens from its card also while two pages are open: before, that press did nothing. | the wait for Kanban from a board 0.2 to 0.4 s less, the whole of tasks 46, 49, 52 and 56 0.1 to 0.3 s less |
| [#5298](https://github.com/growthmora/gtmworks/pull/5298) (#5296) | Ctrl+Z, or ⌘Z, takes back what a notice offers to undo: a chat, a Task or a card put away by mistake, a setting, a move. On a Plan board it undoes as Z does. | task 70: back at once, where Ctrl+Z did nothing and the notice's button was there for six seconds |
| [#5301](https://github.com/growthmora/gtmworks/pull/5301) (#5299) | A message found by the search box, and a file in the Library, open the private chat at that message, lit for a moment. Before, the chat opened at its end and the message was looked for by eye. | Task 61: 17 presses to 2; task 62: 18 to 4 |
| [#5306](https://github.com/growthmora/gtmworks/pull/5306) (#5304) | The search box finds a chat marked Done, by its name and by what was said in it, and an archived Plan card by its name, each after the rest and marked Archived. A Plan card is found by its name also when other cards mention the words. Before, the box said "Nothing matches". | Task 63: 5 presses to 2; task 64: 6 to 3 |
| [#5309](https://github.com/growthmora/gtmworks/pull/5309) (#5307) | An answer copied out, with Copy or by hand, pastes into an email or a document ready to send: headings, lists, tables, links and bold, no marks to clean and no black blocks. The same for a Task, a Plan card and a file an Agent wrote. | Tasks 71 to 77: from 17 marks, or up to 92% of the words unreadable, to nothing left by hand |
| [#5313](https://github.com/growthmora/gtmworks/pull/5313) (#5311) | A brief pasted from a document keeps its addresses, headings, lists and tables, in a chat, a Task, a Plan card, a comment and a whiteboard. Before, the addresses went without a word. | tasks 78 to 80: what is left to put right by hand, 2 addresses, 2 headings and 5 list marks to nothing |
| [#5320](https://github.com/growthmora/gtmworks/pull/5320) (#5319) | A Kanban or Plan board with a year of work on it answers almost as an empty one: a Task opens, moves and closes without the wait, and a carried card follows the hand. | tasks 81 to 84 and 87: 0.4 to 1.2 s less each |
| [#5327](https://github.com/growthmora/gtmworks/pull/5327) (#5323) | A comment on a Task shows as it is sent, the cursor stays in its box, and what is typed next is kept and goes after it. Before, the first letters typed after Enter were lost. | Shown in 0.1 s, on a connection of 250 ms too (0.56 s before) |
| [#5332](https://github.com/growthmora/gtmworks/pull/5332) (#5328) | A chat holds still under the hand while an Agent writes: a line drawn over is the line taken, a message's menu stays where it opened. A private message sent from higher up is in sight. | 3 presses to 1 for a line, 4 to 2 for a menu, 3 to 2 for the message |
| [#5333](https://github.com/growthmora/gtmworks/pull/5333) (#5329) | A Task let go in the space under a short or an empty column of the Kanban board goes into that column. Before, it went back to where it came from. | 2 presses to 1 (task 98). |
| [#5337](https://github.com/growthmora/gtmworks/pull/5337) (#5334) | A name typed with the keyboard still on Arabic, or on English for an Arabic name, is found in every list: an Agent or a teammate after @, a command, a Task, a chat, a board, a Plan card. | No word cleared and typed again, no change of keyboard (tasks 101 to 110). |
| [#5352](https://github.com/growthmora/gtmworks/pull/5352) (#5339) | A chat left partway up, private or Team, opens again at the message one was reading. One answered since opens at its end. | 5 screens of scrolling to 0 at each look at another chat (tasks 111, 112, 120). |
| [#5362](https://github.com/growthmora/gtmworks/pull/5362) (#5353) | A Plan board and the Kanban board open again as far along, and as far down each list, as one left them: by their tab, by Back or after a reload. | 6 screens of searching to 0 at each look elsewhere (tasks 113, 114). |
| [#5366](https://github.com/growthmora/gtmworks/pull/5366) (#5365) | Nothing a person sees: my #5352 made a test of the Team chat fail about one run in six, and this repairs it at its cause. | Other pull requests are no longer stopped by it. |
| [#5369](https://github.com/growthmora/gtmworks/pull/5369) (#5363) | Back brings a long page back to where it was left: an Agent's own page, Settings, the list of all conversations, the Library, the whiteboards. | 1 to 3 screens of scrolling to 0 (tasks 117 to 119). |
| [#5372](https://github.com/growthmora/gtmworks/pull/5372) (#5370) | The search box opened again within two minutes of a result holds the words and what they found, so the next result is one arrow away. | 24 letters typed again to 0 (task 115). |
| [#5375](https://github.com/growthmora/gtmworks/pull/5375) (#5373) | A page just opened has the keyboard: PageDown reads on at the first press, Tab begins in the page, and in a chat PageUp and PageDown turn what is read while the cursor stays in the message box. | 103 presses to 4, 34 to 4, 114 to 17, 33 to 4 (tasks 121 to 125). |
| [#5381](https://github.com/growthmora/gtmworks/pull/5381) (#5378) | "Try again" stands under a message the Agent did not answer, in a private chat and in the Team chat. It sends the message as it was, its files with it. | 4 presses to 1, 4 to 1 and 7 to 1, and 96 letters to none (tasks 132, 134, 135). |
| [#5384](https://github.com/growthmora/gtmworks/pull/5384) (#5382) | A Task or a Routine that the company's model account stopped says why, on the board, in its window, on the Routine's row and on its run's page. An Administrator has the link to Providers there, and anybody else reads whom to ask. | 8 presses to 4 and 6 to 3 (tasks 136, 138), and no question that nobody asked. |
| [#5386](https://github.com/growthmora/gtmworks/pull/5386) (#5385) | A chat whose answer never came says "No reply" on its row and its tab, where both said "Finished". | Nobody finds out hours later that nothing was done (task 133). |
| [#5388](https://github.com/growthmora/gtmworks/pull/5388) (#5387) | What an Agent answers in the second after one left its chat is told as new, where it was counted as read. | No answer goes unseen because one looked away as it landed. |
| [#5391](https://github.com/growthmora/gtmworks/pull/5391) (#5389) | What is written after Stop goes at once, past the messages the Stop held back. | 5 presses to 2 (task 143). |
| [#5392](https://github.com/growthmora/gtmworks/pull/5392) (#5390) | What is sent while an Agent writes a long reply stands under that reply, in sight, or its place says where it is. | Nobody wonders whether a message went, or sends it twice (tasks 147, 148). |
| [#5394](https://github.com/growthmora/gtmworks/pull/5394) (#5393) | A file opens in one viewer everywhere, with its Download, and the next one is an arrow key away. | 16 presses to 6, 8 to 6 with three browser tabs less, and 5 to 3 (tasks 151 to 155, 158). |
| [#5410](https://github.com/growthmora/gtmworks/pull/5410) (#5396) | On a slower laptop, typing, pointing and an open page no longer wait on the Agents' faces: a small face that is doing nothing holds still while your hand works. | The pointer from 10 frames a second to 42, a letter from 96 ms to 72, an open page from 53 % of the processor to 9, all four times slower |
| [#5416](https://github.com/growthmora/gtmworks/pull/5416) (#5407) | A letter you type, and each word of an answer as it is written, no longer make the browser style the whole side panel again. | On a laptop four times slower: a letter from 72 ms to 56 in a private chat and 88 to 72 in the Team chat; what a letter costs in style from 11 ms to 1 (tasks 161, 162) |
| [#5421](https://github.com/growthmora/gtmworks/pull/5421) (#5420) | A list you narrowed with a word is still narrowed when you load it again or come back to it: the Kanban board, a Plan board, all conversations, the Library. | The word is not written again (tasks 178 to 180) |
| [#5429](https://github.com/growthmora/gtmworks/pull/5429) (#5415) | A Task on a full Kanban board follows your hand smoothly, and picking it up or letting it go no longer halts. | On a laptop four times slower: 37 frames a second to 53; the halt as it is picked up from 272 ms to 134 (task 167) |
| [#5430](https://github.com/growthmora/gtmworks/pull/5430) (#5418) | Every browser tab says what is in it: the chat, the board, the card, the page. Ctrl+click, or the wheel, opens a Plan card in a tab of its own. | Five tabs called "gtmworks" are told apart at a look, and a page is found again by its name in the address bar (tasks 171 to 173) |
| [#5434](https://github.com/growthmora/gtmworks/pull/5434) (#5419) | A page printed, or saved as a PDF, holds all that is on it, dark on white, without the app round it: a chat, the Numbers, a Task, a Plan card. | A chat for a client or the Numbers for a meeting is Ctrl+P, where it was a copy by hand or pictures of the screen (tasks 174 to 177) |
| [#5437](https://github.com/growthmora/gtmworks/pull/5437) (#5436) | Nothing a person sees: a test of a chat that failed now and then holds. | |
| [#5440](https://github.com/growthmora/gtmworks/pull/5440) (#5433) | A chat of 600 messages opens a little sooner: its dates are written with one writer for each form, not with five hundred. | On a laptop four times slower with the server 100 ms away: 2.16 s to 2.0 |
| [#5443](https://github.com/growthmora/gtmworks/pull/5443) (#5441) | A long chat scrolls more smoothly on a slower computer. | A chat of 600 messages, four times slower: 22 frames a second to 31 |
| [#5448](https://github.com/growthmora/gtmworks/pull/5448) (#5446) | A Plan card's link, copied from its quick editor or with Ctrl+C, opens the card in gtmworks. | Task 200: whoever pressed it got the board alone, without their chats and Inbox; and pasted on a whiteboard's node it now joins the two |
| [#5453](https://github.com/growthmora/gtmworks/pull/5453) (#5451) | A text an Agent hands over by its name opens as a text, with its headings and lists. | Tasks 201 to 210: it opened as raw Markdown, stars and hashes to be read through |
| [#5458](https://github.com/growthmora/gtmworks/pull/5458) (#5454) | A Plan card copied with Ctrl+C, "Copy link" or Share pastes as its name with its link, in a chat, a comment or a mail. | Task 200: 94 letters written again before, none now |
| [#5461](https://github.com/growthmora/gtmworks/pull/5461) (#5456) | Four small faults of the Plan board met in a meeting: the due dates of the all-boards filter stand in lines and Escape closes it, the first press on "Comments" shows the comments, and `@jonah` in a new card's title puts the one Jonah on it. | Task 195: 7 presses to 6, 1.3 s to 0.9 |
| [#5466](https://github.com/growthmora/gtmworks/pull/5466) (#5455) | The Plan board's keys (J, K, D and the rest) work again once a comment is sent or Members, Labels, Dates or a new card's box closes; the comments of the card gone to next are read, however fast one goes. | Task 193: 15 presses to 12, 1.0 s to 0.6; before, the letter for the next card was typed into the comment just sent |
| [#5469](https://github.com/growthmora/gtmworks/pull/5469) (#5463) | Somebody in several Companies sees which one they are in: the browser's tab says the page and the Company with one unread count, and the forms that add a person or copy an Agent name the Company they act on. | Tasks 217 to 219: the presses are the same; the Company acted on is now named where the act is |
| [#5476](https://github.com/growthmora/gtmworks/pull/5476) (#5472) | Your own tool is tested and then added with one paste of its token; a refused Add keeps it too. The picker that opens a folder as a project says where a folder is made. | Task 230: 15 presses to 12, 23 letters pasted again to none |
| [#5477](https://github.com/growthmora/gtmworks/pull/5477) (#5473) | Agents are told that a business line's own rules hold for its work in a chat too, and that the files people gave them to keep are in their own folder. | Tasks 221b and 222: told in every kind of session of the pinned Engine; what a real model makes of it was not tried |

Filed for others: #5180, a Task or a card made of a sticky note loses its words after the 500th letter; #5314, a table in a Plan card is drawn as bars and dashes (fixed since, by #5317).


## 4. What was left, and questions

**Questions for you:**

1. **All Agents at once, for a new teammate (task 13).** Fifteen of the nineteen presses are one switch for each Agent. A switch "All Agents" at the top of the list would make it five. It is a new control on a familiar screen, so it waits for your word.
2. **The Calendar under an open card.** The board's lists now have room at their end, so any of them can be scrolled out from under the card. The Calendar has no such room: Friday and Saturday stay under it at 1440 wide. Narrowing the Calendar while a card is open would show the whole week, and would redraw it at each card opened. Do you want that?

3. **A card given to somebody who is not on its board.** On a board the whole Company sees, a card's Members list offers everyone, under the words "Board members". Whoever is picked is told, opens the card, and can neither tick a step nor write a comment: "An Admin can let you comment." To work on their own card they ask to join, and an Administrator approves: 4 presses by two people (6 before #5191), and the wait between them. A copied board does the same to everyone on its cards but the person who copied it. My suggestion: when the person giving the card may add people to the board, giving the card adds them as a Member, and the list says so beside each name that is not on it yet. It changes who may write on a board, so it is yours to say.

4. **A Task opened while Ask Lead is open.** Lead's dock lies over the end of the page, and so does an open Task, so the dock covers the Task's Close button and the end of every line. The two notes in the code disagree: the Task window's says that it sits beside the dock, "never under"; the dock's says that it lies over the page. Asking Lead about the Task in front of you is a likely reason to have both open. My suggestion: the Task steps aside while the dock is open. Today: `lab/pictures/task-under-lead-now.png`. Suggested: `lab/pictures/task-beside-lead-proposed.png`. A Plan board's card has the same, and would step aside too.

5. **Bare buttons in an Agent's side panel.** Correcting a memory note, or adding a Routine there, shows Cancel and Save as small square boxes, 22 px high, touching their words. The panel takes the browser's button look away and gives the app's own back only in some places. I have the change ready and tested, so that every button there is the app's round one: `lab/looks/side-panel-buttons/`, with the before and after in `before-after.png`. It is a look, so it waits for your word. My advice is yes.

6. **The arrow keys between Tasks and cards on a board.** Shift and an arrow carry a Task to another column; an arrow alone does nothing but scroll. So the first Task in Review is 86 presses of Tab away on a board with thirteen Tasks in Triage (task 127), and a Plan board is the same. Arrows that go from card to card would make it about six. It is a new way to move on both boards, so it waits for your word.

7. **Messages waiting in a private chat stand still while one is on another page (task 144).** Send an Agent three messages in a row and go to a board: the first is answered, the other two do not begin until the chat is opened again, and its tab says Finished meanwhile. ADR 0049 settles it so ("The queue drains only while a page of that Conversation is open"), and the queue's own tip says it, so I built nothing. The cost: 20 seconds or a whole afternoon away, the Agent has done nothing more. Hermes Desktop, whose way the ADR follows, has changed since it was written: in the pinned version it sends on the waiting messages of chats that are not open (`apps/desktop/src/app/session/hooks/use-background-queue-drain.ts`). My suggestion is the same here: the queue stays in the person's own browser and goes one message at a time, as the ADR has it, but it goes while gtmworks is open on any page. With the browser closed it would still wait. Do you want that?

8. **A Task with a file to work from (task 157).** New task has no place for a file. If the Agent is chosen there, it starts at once and works without it: tried here, the Task was Running before the file could be added, and an Agent is told of a Task's files as it begins; of a later one it learns only if it thinks to ask. The safe way is 7 presses and one thing to know: choose no Agent, make the Task, open it, add the file, then choose the Agent. A Files row in New task, the same as in the Task's own window, would make it 6 with nothing to know: the Task would be made with no Agent, given its files, and only then handed over. It uses the Engine's own acts and keeps nothing here, but it is a new row in a form that copies Hermes's own, so it waits for your word.

9. **A picture pressed in a chat opens smaller than it stood there.** An upright picture is 480 by 600 in the reply and 432 by 540 in the dialog it opens in, with room left empty under it. It could use that room: 524 by 656 on this screen. Before: `lab/looks/one-viewer/chat-after.png`. Suggested: `lab/looks/one-viewer/larger-picture-asked.png`. One line of style, for every place a picture opens in. My advice is yes.

10. **An Agent cannot put a new version of a text on its Task (task 209).** gtmworks tells every Agent that a draft has one copy, its Task's description, and that it is read again before more work (`lib/task-drafts-skill.mjs`). An Agent can write that description once, when it makes the Task: none of Hermes's fifteen board tools changes it afterwards (`tools/kanban_tools.py`, though the command line has `kanban edit` and the board's own page can). So the next version goes into a comment or stays in the chat, the Task keeps the old text, and somebody carries it across by hand: ten presses here. This is a thing Hermes lacks and it is not about people, so by the four lines it is not built and is asked: should gtmworks's plugin give Agents that one tool, over the guarded write it already has for people (`lib/engine/gtmworks-plugin/edits.py`)? It would make the ten presses one sentence.

11. **The Company's name in the top bar (tasks 217 to 219).** With four Companies, the page says which one it is only by a letter on the rail, and two of the four in the demo share one. The place at the top left says "gtmworks" on every page. For a person in more than one Company it could say the Company's name; for everybody else it stays as it is. The phone's drawer already does so, and the reference design has "gtmworks" there on a computer, which is why I ask. My advice is yes: it is the cheapest guard against work done for the wrong client. (The browser's tab and the forms that add a person or an Agent say the name with #5463; that did not wait.)

| Now | Asked |
|---|---|
| ![now](looks/which-company/before.png) | ![asked](looks/which-company/after-name.png) |

12. **A number on Chats when an Agent there waits for an answer (tasks 211 and 215).** The orange number on Inbox counts Tasks and leaves a chat's question out on purpose (`lib/approval-queue.ts`). A question asked in a chat is counted in one place, the head of the list of chats, so from a board, from Agents or from Settings nothing on the rail says that an Agent stands still. On a phone the menu's button has said it since #4434. The same number on Chats, in the same orange, would say it on a computer; it is what the side panel reads already, nothing new is kept. My advice is yes.

| Now | Asked |
|---|---|
| ![now](looks/which-company/before.png) | ![asked](looks/which-company/after-count.png) |

13. **Notifications are chosen in each Company apart (task 215).** Turned on in one Company, the others stay silent, and the setting says "on in this browser". And a notification names the Agent but not the Company, where every Company has an Agent called Lead. Two answers I would take: on in every Company of the person when turned on in one, with the switch still there to silence one; and the Company's name in the title for a person in more than one. Neither is built, since the first changes what somebody has chosen.

14. **A file beside its chat in half of the screen (task 233).** An open file stands beside the chat only where the chat is 860 px wide or more, and covers the whole window below that. In half of a screen it always covers, so what to change is held in the head: the file is closed, the message written, the file opened again. Each side may be as narrow as 360 px by the design's own rule, so 720 is enough for both. It is one number (`roomForBoth`, `app/artifact-area.tsx`) and holds for whiteboards an Agent drew too. The pictures were taken with that number changed and nothing else. At 960 the side panel has to be folded for it. May I ship it?

| | Now | With 720 |
|---|---|---|
| Half of a 1920 screen, side panel folded | ![now](looks/half-screen/file-960-before.png) | ![asked](looks/half-screen/file-960-after.png) |
| Half of a 1440 screen | ![now](looks/half-screen/file-720-before.png) | ![asked](looks/half-screen/file-720-after.png) |

**Left:**

- Moving a campaign's dates together (task 14) and writing three alike Tasks (task 20) each need something new. They are ideas for a later round.
- The bell's 1.5 s (task 17): a tested decision, so that a page is drawn first. A card opened from it takes 0.7 s the first time and 0.4 s after.
- Walked and found sound: pasting a picture and asking about it, the last words recalled with the Up arrow, a comment's draft kept through Escape, another Task and Back, the Plan board's one-letter keys with a menu open.
- Walked with the third ten and found sound: a new Agent from the ready-made ones, a file given to an Agent, a conversation put off, a Routine moved to another day, the board's filter, the Library. In a message being corrected, Enter writes a new line and Ctrl+Enter reruns it: left on purpose, since a rerun drops what came after it.
- Walked on a slow connection (100 ms each way, 20 Mbit/s) and found sound: the first ten cost 0.1 to 0.2 s more at most steps. The longest wait is the first message of a new chat, 1.1 s until its page is drawn, and the person's own words show 60 ms after Enter.
- Pressed twice by an impatient person, with 400 ms on each request: a Task, a private and a Team message, a Task's comment, a Plan card and its comment were each made once.
- All 46 kinds of link on 23 pages open in the same page, the Inbox's Tasks since #5216.
- What is typed and then left, on every form that takes a sentence: a Task, a message, a card and Company knowledge keep it, an Agent's settings ask first, and the six of #5225 keep it now. Left as it is: a Business line's two short fields. Escape in Company knowledge and in a Task's description is Cancel, on purpose, and drops the words.

- Walked with the fifth ten and found sound: a permission given in one press, a passage quoted, the "/" list, a Task given to another Agent from its window, "Archive everything in Done" with its Undo, the Activity log's filters, a memory note forgotten and brought back. What was not sound is #5263 and #5271.
- With the connection gone at the moment of sending (a new chat, a chat, a Team chat, a new Task, a Task's comment, a card's comment and description, Company knowledge), every one keeps the words and says so. The one that lost them was the Plan board itself, repaired in #5234.
- Going from one chat to another draws the whole side panel again (#5435). It was built and measured: nobody would feel the difference (four pairs on the slower laptop: tasks 182, 183 and 190 differ by 0.05 s at most, and not all the same way), so twenty-one files are not changed for it. The change is kept in `lab/left/side-panel-draws.patch`.
- Opening gtmworks (task 181): the page is drawn after about 1.3 s on the slower laptop, and the browser then takes the better part of a second to make all of it live at once, before the first letter shows. That second is spread over some hundred parts, the largest a twentieth of it, so there is no one cause to repair. React can make a page live piece by piece, the message box first; but, by its own code (read, not tried), it then sends the side panel after the page, which would jump as it opens; so it is left.
- The search box could read the chat under its highlighted row before Enter is pressed (task 190). It saves 0.07 s of 1.7: most of that wait is the typing. Kept in `lab/left/search-row-early.patch`.
- Filed for somebody else to build: right after the first set-up of a workspace, a link pressed in the first half second is dropped and New chat stays open (#5368). It happens once in a workspace's life.

**Paused** on 28 December at `Hermes: pause`. Nothing is open. Two repairs of the twenty-fourth ten are built and kept on their branches, with no pull request yet:

- #5474, a carried Task that moves the board in a narrow window: `claude/gtmworks-perf-features-vtfhs4-narrow-board`. Its new case is green, and red without the change. Left: the ten copies, the source tests, `./ci.sh tree`, a last look at the drop on a phone.
- #5475, a Routine's new time and the Dates box's Save under the edge: `claude/gtmworks-perf-features-vtfhs4-below-fold`. Its browser case is green, and red without the change. Left: the ten copies, the other Plan board specs, the source tests, `./ci.sh tree`.

Then the "now" figures of 235, 236 and 240, and two tens whose walks had only begun, with no figure yet: somebody goes on leave and another takes over (241 to 250), and the day of a reviewer and of a Viewer (251 to 260). Their briefs and first scripts are in `lab/measure/next/`.

**A test of mine that others had to repair:** #5394 changed what a press on a sent picture does, and a test that runs only after the merge still waited for a new tab (#5398, repaired in #5399). Since then the whole suite runs on my branch before the merge when a change reaches several screens.

## 5. What could not be judged here

- A real paste between gtmworks and Gmail, Google Docs, Word or Excel (#5309, #5313): it was tried with a plain page of rich text and with HTML written as those programs write it.
- How long an Agent really thinks, and what its answers are worth: the local Engine is the test one, with no model.
- What a real install's network adds to each wait.
- How the waiting compares with the first days' figures: the machine's own speed changes from day to day.
