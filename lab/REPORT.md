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

> **The waiting figures in the four tables below are too high, before and now alike, and are being measured again.** The tool that
> timed them looked at the page only every half second once 0.3 s had passed, so a wait of 0.35 s was written down as 0.8 s. Found
> on 25 December, when an Agent's page that opens in 0.5 s was written down as 1.3 s. Presses, page changes and words typed again
> are counted, not timed, and stand. So do the times given for #5212, which were read on the page's own clock.

Measured on `main` at `991da0e67`, the production build, with the demo Company, as an Administrator, at 1440x900. Each task starts
on the page the app opens on and takes the shortest way the product offers with its own controls. Three runs; waiting is the
middle one. **An arrow is before and now**; now is `main` at `389901152` with the last two pull requests of section 3 on it, three
runs, each from a clean start.

| | Task | Presses | Page changes | Waiting, s | Words typed again | To remember or copy |
|---|---|---|---|---|---|---|
| 1 | Ask an Agent and put the answer on a Plan card | 10 | 5 | 2.4 | 0 | copy: the answer, to the clipboard; remember: which card on which board it is for |
| 2 | Correct an Agent while it works, then one passage of its answer | 6 | 2 | 1.1 | 0 | nothing |
| 3 | Turn a request into a Task, then review what came back | 12 → 13 | 4 | 3.2 → 3.7 | 131 letters → **0** | copy: the answer, once (before: remember it, and type it again); remember: what is wrong with the work, while the reason is written over it |
| 4 | Find what an Agent said last week, and go on from it | 3 | 1 | 0.8 | 0 | remember: a word that was in it |
| 5 | Plan one piece of work on a board: who, when, label, three steps | 20 → **17** | 4 | 2.6 → **2.0** | 0 | nothing |
| 6 | Answer what waits on you: a question and a piece of work | 6 | 1 | 1.6 | 0 | nothing |
| 7 | Read what four Routines made overnight, and go on from one | 16 → **8** | 4 → **3** | 3.9 → **2.5** | 33 letters → **0** | nothing |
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
- **Task 3 has a press more and nothing to retype.** The answer is copied and pasted, and becomes the Task's title and description.
- **The other waits are the same.** The new runs each start on a server just started, so a first opening costs up to 0.5 s more; 3 and 7 hold that.
- **Task 5 was the dearest.** A card's people, label, date and checklist each opened a box of their own. The first table said 21
  presses; 20 is right, since Shift+Enter in the composer already added a card and opened it, and the walk had missed that.
- **Task 7 was second.** What a Routine wrote in the night was in Settings, two presses for each Routine, and the page of a run ended there:
  there was no way on from it, not even Copy.

Run it again: `bash lab/measure/up.sh <repository>` for a clean start (45 s), then `bash lab/measure/run.sh <repository> <name>`.

### The next ten, as other people

A new Contributor, an Administrator of a Company with sixteen Agents, and somebody back after a week. Measured the same way; two runs now, waiting is the longer.

| | Task | Presses | Page changes | Waiting, s | Typed again | What it costs |
|---|---|---|---|---|---|---|
| 11 | Ask one of sixteen Agents, by its name | 4 or more → **3** | 2 | 1.3 → 1.5 | 0 | nothing now; before, the search box highlighted a message, not the Agent whose name was typed |
| 12 | Give a Task to one of sixteen Agents, by the keyboard | 9 → **7** | 2 | 1.1 → **0.9** | 0 | nothing now; before, the menu was walked with the arrows |
| 13 | Invite a teammate, with a Role and every Agent | **19** | 1 | 2.7 | 0 | one switch for each Agent: question 1 |
| 14 | Move six cards of a campaign a week later | 37 → **32** (the 37 is counted, not walked: 5 presses only closed the card before) | 8 | 4.5 | **120 letters** | each card's two dates are read, counted a week on, and typed |
| 15 | Start a stopped Task again | 4 | 2 | 1.5 | 0 | nothing |
| 16 | A Contributor's first day: find the work, tick a step, ask | 7 | 3 | 1.7 | 0 | nothing |
| 17 | Answer a comment from the bell | 4 | 1 | 3.4 | 0 | the bell is read 1.5 s after a page opens, on purpose, so that the page comes first |
| 18 | Back after a week: see what moved, open it | 4 | 2 | 1.0 | 0 | nothing |
| 19 | Next month's board from this month's | 4 | 2 | 1.7 | 0 | nothing |
| 20 | Three alike Tasks for three Agents | **17** | 2 | 4.3 | **142 letters** | each Task is written from nothing |

Run it again: `bash lab/measure/up.sh <repository>`, `bash lab/measure/team.sh <repository>`, then `node lab/measure/others.mjs`.

### The third ten, everyday work of another kind

Planning on the Calendar, keeping order, and changing what is already set, in the same Company of sixteen Agents. Before is `main` at `389901152`; now adds #5199, #5201 and #5208 below. Three runs of each, the middle one.

| | Task | Presses | Page changes | Waiting, s | Typed again | What it costs |
|---|---|---|---|---|---|---|
| 21 | Move this week's work on the Calendar to another day | 6 → **5** | 2 | 1.9 | 0 | nothing now; before, the month opened at its top and was scrolled down to this week first |
| 22 | See only my cards that are due soon | 6 | 2 | 1.6 → 1.5 | 0 | nothing |
| 23 | Correct a message just sent | 4 | 2 | 2.5 → 2.4 | 0 | nothing |
| 24 | Add an Agent for a new kind of work | 3 | 2 | 2.3 → 2.4 | 0 | nothing |
| 25 | Give an Agent a file it keeps | 3 | 1 | 1.4 → 1.2 | 0 | nothing |
| 26 | Turn a paragraph of advice into a Task | 13 → **9** | 3 | 3.7 | 44 letters → **0** | nothing now; before, its title was cut out of the paragraph and typed |
| 27 | Put a conversation off until tomorrow | 3 | 0 | 1.2 | 0 | nothing |
| 28 | Answer a teammate in the Team chat | 2 | 0 | 0.4 → 0.5 | 0 | nothing |
| 29 | Move a Routine to another day | 7 | 1 | 2.2 → 2.5 | 0 | nothing |
| 30 | Ask the lead Agent about the week's numbers | 4 → **3** | 1 | 2.5 → 2.4 | 0 | nothing now; before, whoever typed straight after Ctrl+J left the page |

A tenth or two of a second either way is the machine, not the app. Tasks 25 and 26 have fewer than three runs on one side: in the others my walk went wrong, not the app. The files are in `lab/measure/runs/`.

These runs showed one wait that no table had named: the first time a dialog is opened, it stood still for a third of a second with its code already there. That is #5212 below, and is not in this table.

Run it again: `up.sh` and `team.sh` as above, then `node lab/measure/third.mjs`.

### The fourth ten, work begun again and questions between people

In the same Company of sixteen Agents. Before is `main` at `fa50630fc`; now adds #5216, #5219 and #5225 below. Three runs of each, the middle one.

| | Task | Presses | Page changes | Waiting, s | Typed again | What it costs |
|---|---|---|---|---|---|---|
| 31 | Find a finished Task and read its result | 2 | 1 | 0.8 | 0 | nothing |
| 32 | Change what an Agent is told to do | 5 | 2 | 2.3 → 2.2 | 0 | the wait: more than a second of it is the Agent's own page |
| 33 | See which Agent was used most this month | 2 | 1 | 1.4 | 0 | nothing |
| 34 | Ask a teammate about a card, on the card | 6 | 3 | 1.7 | 0 | nothing |
| 35 | Answer a teammate's question on a card | 4 | 1 | 2.7 → 2.9 | 0 | the bell's wait, as in task 17 |
| 36 | Go through what waits on me, one after the other | 7 | 1 | 2.5 → **1.1** | 0 | nothing now, and Enter and Escape are enough; before, Escape closed nothing after an answer |
| 37 | Write a Routine, with a look at a chat halfway | 9 | 4 | 3.6 → 3.5 | 49 letters → **0** | nothing now; before, its words were gone after the look |
| 38 | Put a fact right in what the Agents know | 4 | 1 | 1.3 → 1.6 | 0 | nothing |
| 39 | Put a link from elsewhere on a card | 3 | 2 | 1.2 | 0 | nothing: it is pasted on the open card |
| 40 | Start the next campaign from this month's board | 6 → **4** | 2 | 2.0 → 1.7 | 0 | nothing now; before, the new name was typed in front of the old one unless that was chosen first |

A few tenths either way is the machine. In task 36 my walk pressed Escape twice for nothing before, and its files say 9; the table counts a person who knows to press Close.

Run it again: `node lab/measure/fourth.mjs`.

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
| [#5216](https://github.com/growthmora/gtmworks/pull/5216) (#5214) | Going through the Inbox: a Task that waits opens over the same page. After an answer, a pass or a move, Escape closes it and the next one has the keyboard, so Enter opens it. Before, each Task loaded the whole page again, and each act left the keyboard on nothing, on the board too. | Task 36: 2.5 s of waiting to 1.1; Enter and Escape alone take a person through the list |
| [#5219](https://github.com/growthmora/gtmworks/pull/5219) (#5218) | Copy board, Create board from template, a label's, an attachment's and a chat's name open with the old name chosen, so the new one is typed over it. Before, a copy came out as "Winter CampaignAutumn Campaign". | Task 40: 6 presses to 4 |

On its way, merged by its checks:

| Pull request | What a person gains | Measured |
|---|---|---|
| [#5225](https://github.com/growthmora/gtmworks/pull/5225) (#5222) | A Routine half written is still there after a look at another page or a reload, and so are an Agent's memory note, a Skill, your note, your bio and the company's description. Before, all six were lost and nothing was said. | Task 37: 49 letters typed again to none |

Filed for others: #5180, a Task or a card made of a sticky note loses its words after the 500th letter.


## 4. What was left, and questions

**Questions for you:**

1. **All Agents at once, for a new teammate (task 13).** Fifteen of the nineteen presses are one switch for each Agent. A switch "All Agents" at the top of the list would make it five. It is a new control on a familiar screen, so it waits for your word.
2. **The Calendar under an open card.** The board's lists now have room at their end, so any of them can be scrolled out from under the card. The Calendar has no such room: Friday and Saturday stay under it at 1440 wide. Narrowing the Calendar while a card is open would show the whole week, and would redraw it at each card opened. Do you want that?

3. **A card given to somebody who is not on its board.** On a board the whole Company sees, a card's Members list offers everyone, under the words "Board members". Whoever is picked is told, opens the card, and can neither tick a step nor write a comment: "An Admin can let you comment." To work on their own card they ask to join, and an Administrator approves: 4 presses by two people (6 before #5191), and the wait between them. A copied board does the same to everyone on its cards but the person who copied it. My suggestion: when the person giving the card may add people to the board, giving the card adds them as a Member, and the list says so beside each name that is not on it yet. It changes who may write on a board, so it is yours to say.

4. **A Task opened while Ask Lead is open.** Lead's dock lies over the end of the page, and so does an open Task, so the dock covers the Task's Close button and the end of every line. The two notes in the code disagree: the Task window's says that it sits beside the dock, "never under"; the dock's says that it lies over the page. Asking Lead about the Task in front of you is a likely reason to have both open. My suggestion: the Task steps aside while the dock is open. Today: `lab/pictures/task-under-lead-now.png`. Suggested: `lab/pictures/task-beside-lead-proposed.png`. A Plan board's card has the same, and would step aside too.

**Left:**

- Moving a campaign's dates together (task 14) and writing three alike Tasks (task 20) each need something new. They are ideas for a later round.
- The bell's 1.5 s (task 17): a tested decision, so that a page is drawn first. A card opened from it takes 0.7 s the first time and 0.4 s after.
- Walked and found sound: pasting a picture and asking about it, the last words recalled with the Up arrow, a comment's draft kept through Escape, another Task and Back, the Plan board's one-letter keys with a menu open.
- Walked with the third ten and found sound: a new Agent from the ready-made ones, a file given to an Agent, a conversation put off, a Routine moved to another day, the board's filter, the Library. In a message being corrected, Enter writes a new line and Ctrl+Enter reruns it: left on purpose, since a rerun drops what came after it.
- Walked on a slow connection (100 ms each way, 20 Mbit/s) and found sound: the first ten cost 0.1 to 0.2 s more at most steps. The longest wait is the first message of a new chat, 1.1 s until its page is drawn, and the person's own words show 60 ms after Enter.
- Pressed twice by an impatient person, with 400 ms on each request: a Task, a private and a Team message, a Task's comment, a Plan card and its comment were each made once.
- All 46 kinds of link on 23 pages open in the same page, the Inbox's Tasks since #5216.
- What is typed and then left, on every form that takes a sentence: a Task, a message, a card and Company knowledge keep it, an Agent's settings ask first, and the six of #5225 keep it now. Left as it is: a Business line's two short fields. Escape in Company knowledge and in a Task's description is Cancel, on purpose, and drops the words.

## 5. What could not be judged here

- How long an Agent really thinks, and what its answers are worth: the local Engine is the test one, with no model.
- What a real install's network adds to each wait.
