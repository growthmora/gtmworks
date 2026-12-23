# Polish walk

The app was used as an Administrator, a Manager, a Contributor and a Viewer at 1440x900 and 390x844, on the local stack with the demo team and the fake Engine. This list was written before the first fix, ranked by how much each thing would bother a daily user. The last column says what became of each: fixed, with its pull request; left, with the reason; or a question for Omar (section 7).

## 1. Broken or unreadable: seen every day

| # | Where | What is wrong | Outcome |
| --- | --- | --- | --- |
| 1 | Agent page, Log tab | The log has no styles there: a lock icon about 760 px wide fills the page, the avatar letter stands alone | Fixed: #4075 |
| 2 | Chats side panel | "Mark all as read" breaks into four lines beside the Conversations heading as soon as one chat is unread | Fixed: #4073 |
| 3 | Chats side panel | The Conversations sort and group menu is cut off on its left (words lose their first letters) and runs out of the window's bottom | Fixed: #4073 |
| 4 | Every on/off switch | The knob sits 6 px off: off looks half on, on hangs over the track's end | Fixed: #4070 |
| 5 | Settings › Members (Administrator, Manager) | One member takes about 240 px: Password link, Role, Save, Remove and a sentence at four different indents; on a phone "Contributor" is cut and everything is squeezed into 100 px | Fixed: #4091 |
| 6 | Phone drawer | A long chat title runs under the "Done" button, text over text | Fixed: #4073 |
| 7 | Phone, Agents | The page's head is a lone "5" with two bare icons on a second row | Fixed: #4075 |
| 8 | Settings › Providers, Add an account | The window has no padding and the magnifier is drawn over the words "Search providers" | Fixed: #4070 |
| 9 | Kanban, Boards window | No padding: title, buttons and note stand on the window's edge | Fixed: #4070 |
| 10 | Kanban, selection bar | "1 selected" and "Select all visible" break into two and three lines | Fixed: #4085 |
| 11 | Lists' Sort and Filter (Agents, Members, Routines, Apps) | The icon is stuck to the word with no box round it; the menu's options are 18 px high with no padding | Fixed: #4070 |
| 12 | Plan board, Create and Information menus | Icons are black on dark grey | Fixed: #4084 |
| 13 | Plan board, Your activity | Rows are numbered "1. TODAY, 2. Maya…" and the numbers lie over the side menu's border | Fixed: #4084 |
| 14 | Plan board, Export | The tick box floats in the middle of the page, away from its label | Fixed: #4084 |
| 15 | Plan board, Share | The role choice cuts "Member" to "Membe" | Fixed: #4084 |
| 16 | Phone, Plan board | The board's name is cut to "Aut…" | Fixed: #4084 |
| 17 | Phone, Your cards | The table is squeezed until words break letter by letter and label names leave their chips | Fixed: #4084 |
| 18 | Phone, Calendar view | A cut "+ Ad" button in every day, one over the other | Fixed: #4084 |
| 19 | Plan board, Your cards | Due dates in dark text on dark green and dark red | Fixed: #4084 |
| 20 | Plan board, faces in the bar and in Views | Dark initials on dark blue | Fixed: #4084 |

## 2. Jumps, and things that do not hold still

| # | Where | What is wrong | Outcome |
| --- | --- | --- | --- |
| 21 | Agent page | The About arrives late and pushes the tabs and the page down | Fixed: #4075 |
| 22 | Agents | Every card grows when the Abouts arrive (layout shift 0.12 on a phone) | Fixed: #4075 |
| 23 | Settings › Apps | The whole page drops 50 px when the apps arrive (0.41) | Fixed: #4115 |
| 24 | Settings › Tools' keys | The groups move twice while they load (0.12) | Fixed: #4115 |
| 25 | Conversation | The message box sits 27 px higher in a conversation than in a new chat; in a phone's Team chat it touches the tab bar | Fixed: #4114 |
| 26 | Plan board views | Table, Calendar, Timeline and Dashboard stop 75 px above the window's bottom | Fixed: #4126 |

## 3. Disorganised or duplicated

| # | Where | What is wrong | Outcome |
| --- | --- | --- | --- |
| 27 | Inbox side panel | An internal note is shown to everyone: "Trello's Inbox, Planner and Split screen are not in gtmworks, on purpose (decision 0201)" | Question 1: Omar said yes, done in #4136 |
| 28 | Agent page | The Tools list is drawn twice, on Tools and on Settings; Settings is over 3,600 px long | Fixed: #4075 |
| 29 | Agent page, Tools | 22 locked rows quote ADR numbers | Left: the approved layout's own README asks for the decision's number on a held row |
| 30 | Your account | A box says there is no theme and no language to choose (ADR 0070); password is at the far end | Question 2: Omar said yes, done in #4136 |
| 31 | Your profile | A box says the Engine's pets and skins do not show here | Omar said yes: done in #4136 |
| 32 | Usage | Top Skills, Top tools and Insights say the same emptiness three times; notes stick to the figures; the Per day column is misaligned; "By kind of work" is five boxes whose figures do not line up | Fixed: #4115 |
| 33 | Settings › Company | Labels stick to the field above; "AI for the whole Company" holds "Company-wide AI"; a reader gets boxes to type in | Fixed: #4115, #4117 |
| 34 | Settings › Apps | "Connect apps" on the page, "Apps" in the menu; "Add your own tool" out of line | Fixed: #4115 |
| 35 | Settings › Agents | "Talk to Ads Analyst" appears beside "Ask Lead for an agent" for no reason a person can see | Question 3: Omar said yes, done in #4136 |
| 36 | Settings › Company knowledge | Two cards explain the page and fill half of it | Fixed: #4115 |
| 37 | Routines | Six actions in a loose row, "How it runs" alone on a second line | Fixed: #4115, #4120 |
| 38 | Library, Numbers, Activity log | The title twice (Library on a computer, the others on a phone); Numbers and the log have no page bar like every other page | Fixed: #4095 |
| 39 | Agent page | Name, face and state twice; the About ends in a loose " ·" | Fixed: #4075 |
| 40 | Agent page, Files | The same sentence twice when empty; it calls Library "Files" | Fixed: #4075 |
| 41 | Lead's dock | "This chat is just between you and Lead" and "Private: only you and Lead read this" together | Fixed: #4114 |
| 42 | Plan board | A second bell beside the app's own, with the same number | Question 4: Omar said yes, being built in #4131 |
| 43 | Plan board pages | Guests, Reported content, Import and Views lose the side menu that opened them | Left: each page keeps its own clear way back; giving it the side menu would change the approved layout |
| 44 | Kanban task | Archive in the row and again under More | Left: Archive in the row is in the approved layout, and the one under More is tested |

## 4. Uneven look and words

| # | Where | What is wrong | Outcome |
| --- | --- | --- | --- |
| 45 | Choices (select boxes) | Many have no arrow and look like text fields: Auto-archive, Workspace, Parent task, every Agent setting | Fixed: #4070 |
| 46 | Team chat | "02:00 PM" where every other screen says "2:54 PM"; its messages carry no day | Fixed: #4096 |
| 47 | Activity log, Agent page | "Maya Chen made the agent through the main agent “Copywriter”"; "installed the add-on plan board" | Fixed: #4096 |
| 48 | First run, Forgot password | Both name a "Team" page; it is Settings › Members | Fixed: #4096 |
| 49 | First run | The Role list is out of line at Contributor | Fixed: #4116 |
| 50 | Page bars | The main button is a pill that fills the bar (Skills), a small square corner (Kanban, Plan) or a white block (phones) | Fixed: #4084, #4085, #4095 |
| 51 | All conversations | On a phone titles are cut to "Autumn launc…" by an Archive button that is also in the row's menu; the tools are wider than the list | Fixed: #4095, #4119. Archive stays in the row, as the layout draws it |
| 52 | New task | The Agent is a centred pill among boxes; a normal fact is in red | Fixed: #4085 |
| 53 | Phones | Dialogs lose their round corners; Settings' bar is an arrow and a gear | Fixed: #4070. Settings' bar is the approved layout's |
| 54 | Plan board, Up next | Not in date order: 21 Dec, 22 Dec, 8 Jan, 25 Dec | Left: your own cards come first on purpose, and a test holds it (#2458) |
| 55 | Plan board | "Workspace" and "Company" for one thing; a board tile in a blue the board does not have; the description mark on a card sits low; tick boxes are not square | Fixed: #4084 |
| 56 | Viewer | "As soon as you write to Lead, you'll find it here", to someone who cannot write | Fixed: #4073 |
| 57 | Search | Its help leaves out boards, cards and tasks, which it finds | Fixed: #4096 |
| 58 | Attached file | "Could not pre…" cut in the chip | Fixed: #4114 |
| 59 | Page not found | The button touches the sentence | Fixed: #4116 |
| 60 | Boxes in Settings and Agent pages | Title, text, rows and buttons start at five different indents | Fixed: #4070, #4075, #4115 |
| 61 | Chat row's menu | Runs out of the window's bottom | Fixed: #4073 |
| 62 | Sign in | "Wrong email or password." looks like any other line | Fixed: #4116 |
| 63 | Settings › Company | A logo can be uploaded, but it is drawn nowhere except in Settings | Fixed: #4116 |

## 5. Found on the later walks, after the first fixes

The last twenty came from opening every popover, menu, window and confirmation one after another, from dragging and deleting for real, and from the test runs of the last pull requests.

| # | Where | What was wrong | Outcome |
| --- | --- | --- | --- |
| 64 | Settings › Company, as a reader | Every detail was a box to type in, though nothing could be saved | Fixed: #4117 |
| 65 | Kanban and lists, as a Viewer | Empty places told a person who cannot write to give work | Fixed: #4117 |
| 66 | Plan board card | A long file name pushed the Attachment window's buttons off its side; on a phone the bar of actions lay over the card's text | Fixed: #4118 |
| 67 | Plan board card, archived | It looked like any other card and offered a comment box that refused | Fixed: #4118 |
| 68 | Plan board, Search and Create board | Filters and fields out of line | Fixed: #4118 |
| 69 | Settings › Routines, phone | Changing a routine's time dropped its on/off switch under the form, beside Delete | Fixed: #4120 |
| 70 | Settings › Add-ons, profile, voice, own tool, phone | Words squeezed into 100 px; fields and choices of uneven width; labels stuck to the field above | Fixed: #4120 |
| 71 | Your account | Save on the right here and on the left on every other page; Save note never at rest | Fixed: #4120 |
| 72 | Settings › Apps and Company knowledge | What stands under the list was drawn first and thrown down the page as the list arrived | Fixed: #4120 |
| 73 | Every page, Arabic | A long Arabic title or name lost its first words, not its last | Fixed: #4119 |
| 74 | All conversations, phone | Titles cut at about twelve letters; choosing several broke Cancel and Archive onto two lines | Fixed: #4119 |
| 75 | Settings › Backups, install owner | Nine things run together as two walls of text | Fixed: #4125 |
| 76 | Settings › Engine logs, install owner | White rules between rows, actions that looked like loose words, and a switch nobody can turn on | Fixed: #4125 |
| 77 | Plan board, Timeline | Bars of three to six days showed no card name | Fixed: #4126 |
| 78 | Plan board, Calendar, phone | No card's name was shown, and a second label ran into the next day | Fixed: #4126 |
| 79 | Plan board, Dashboard, phone | Chart words about 5 px high over an empty half tile | Fixed: #4126 |
| 80 | Plan board, every view and the board | A 74 px strip kept empty at the foot | Fixed: #4126 |
| 81 | Plan board home, phone | Two "+" buttons side by side: one was a sparkle drawn too thin | Fixed: #4126 |
| 82 | Plan board, everywhere | Every refusal and failure (a file too large, a change not saved, a link that is none) was written in a line one pixel wide: nothing was seen | Fixed: #4121 |
| 83 | Your note, Your voice, Company-wide AI | With no connection the whole page was replaced by "Could not load this page", and what was typed was gone | Fixed: #4128 |
| 84 | Every page, no connection | A red bar pushed the whole app down and stayed | Fixed: #4128 |
| 85 | Every notice, phone | A long notice got half the width and its words left the pill | Fixed: #4127 |
| 86 | Kanban, a Task's files | Each file's × stood on a line of its own | Fixed: #4127 |
| 87 | Viewer, Chats | The pen opens a new chat a Viewer cannot write in | Left: a test holds that a Viewer has the same navigation, New chat included |
| 88 | Team chat | Send is bright while the box is empty | Left: the approved layout draws it so |
| 89 | Settings, and a long conversation on a phone | Scrolling past the end pushed the whole app up over an empty screen: the document was up to 4,875 px tall in an 844 px window | Fixed: #4142 |
| 90 | Chats, a long link in the message box | A line with no break widened the whole chat under the side panel, Send with it | Fixed: #4142 |
| 91 | Any row with a ⋯ menu | The menu vanished, with the keyboard, when a chat answered and moved up the list or from Yesterday to Today | Fixed: #4142 |
| 92 | Settings › Apps | An app pressed far down the list opened at its end, its name off the screen | Fixed: #4142 |
| 93 | Plan board, dragging | A card being dragged was not drawn at all, a list fell apart, and a checklist row was see-through | Fixed: #4144 |
| 94 | Plan board, a deleted board or card | An old link opened a bare white page saying "Not found" | Fixed: #4144 |
| 95 | Plan board, Delete comment and Remove from board | Red words on the same red: a button with nothing on it | Fixed: #4144 |
| 96 | Plan board, the board's menu | Change background drew its tiles over each other; ticks and radio buttons were ovals; an Admin's face was a bar; back arrows stood too high | Fixed: #4144 |
| 97 | Plan board card | A new item's field was half the card's width; on a phone renaming a checklist left 85 px, and rows did not line up | Fixed: #4144 |
| 98 | Plan board, Calendar, phone | Adding a card squeezed its form into a day 52 px wide | Fixed: #4144 |
| 99 | Plan board, a phone's strips of pages | The page the person is on was not shown in the strip | Fixed: #4144 |
| 100 | Plan board, smaller | Green switches among white ones, "by By anyone", a play button over its words, reports out of line, a pop-up far from its button | Fixed: #4144 |
| 101 | Settings › Tools' keys, phone | Give a key wrote the key's name one letter a line | Fixed: #4143 |
| 102 | Kanban, a Task's Waits for and Children | The list of Tasks opened past the window's left edge and lost their names | Fixed: #4143 |
| 103 | Open a folder as a project | The Agents and the folders ran out of the window's side | Fixed: #4143 |
| 104 | A new chat and Lead's dock, "/" | A command ran into its words ("Make a new agent/agent") | Fixed: #4143 |
| 105 | Conversation menu, Rename, Labels, Import, Search | Rows broken in two, a field half as wide as its window, labels of two sizes, the browser's bare file button | Fixed: #4143 |
| 106 | The chat's side panel, Routines | Three buttons were bare boxes | Fixed: #4143 |
| 107 | Leave a note, new since the first walk | A phone's bar folded into three rows over the page's name; its signs were a musical note, an emoji and typed characters | Fixed: #4148 |
| 108 | Leave a note, on the Plan board | The shortcut and a pick sometimes did nothing inside the board, and never after a move to another board | Fixed: #4148 |

## 6. The ten changes a daily user will feel most

Before is on the left, after on the right, at 1440x900 and 390x844.

1. **The app stays in its frame.** In Settings and in a long conversation, scrolling past the end pushed everything up over an empty screen (#4142). ![](pictures/frame-still.webp)
2. **You see what you drag** on the Plan board: the card itself was not drawn (#4144). ![](pictures/plan-dragging.webp)
3. **The Plan board's small windows** read right: buttons with words, whole panels, a real page for a deleted card (#4144). ![](pictures/plan-windows.webp)
4. **Switches, choices, sort and filter, and small windows** draw right on every screen (#4070). ![](pictures/controls-lists.webp) ![](pictures/controls-windows.webp)
5. **The Chats panel** keeps its heading, menus and titles whole (#4073). ![](pictures/chats-panel.webp)
6. **An Agent's page** holds still, its Log can be read, and each part is there once (#4075). ![](pictures/agent-page.webp)
7. **Settings › Members** is one short block a person, on a phone too (#4091). ![](pictures/members.webp)
8. **The Plan board's views** name every card, and a phone's Calendar and Dashboard can be read (#4126). ![](pictures/plan-views.webp)
9. **The Plan board says why** something did not work, where it said nothing (#4121). ![](pictures/plan-notices.webp)
10. **Every page has one bar**, with its name once and its main button in one shape (#4095). ![](pictures/page-bars.webp)

The other pictures are in `lab/pictures/`: Tools' keys, a Task's lists and small windows, leaving a note, the Plan board's look, Settings' pages, long Arabic titles, the message box, a lost connection, notices and files, the Kanban, messages' days and words, the edges of the app (sign in, used links, the logo), readers' views, the Plan board's card, Settings on a phone, and the install owner's two sections.

## 7. Questions for Omar

Omar answered five of these on 22 December, and other sessions took them:

- **Inbox's note, the "Theme and language" and "Pets" boxes, "Talk to Copywriter", and an Agent's settings in two places** (questions 1, 2, 3 and 5): done in #4136, and looked at again after it merged.
- **Two bells** (question 4): being built, #4131.

Still open. Each needs a decision or goes against one, so nothing was built:

6. **Guests, Reported content and Import** on the Plan board open without the side menu that led there. They have a way back. Should they keep the menu?
7. **A Viewer's New chat pen** opens a chat the Viewer cannot write in. A test holds that a Viewer has the same navigation as everyone. Should the pen be hidden, as it is on the Agents' faces?
8. **Help** opens GitHub, which asks for a GitHub account a team member may not have. Should it lead somewhere in the app?
9. **Remove in Settings › Add-ons** takes the Plan board away from the whole Company at one press, with no question. Its data is kept and Install brings it back. Should it ask first?
10. **Leave a note**: once a note is saved, the bar's Close becomes Send, so it cannot be put away without sending. Should Close stay beside Send?

The settings' words were left to #4089, which covers every section.

## 8. What was checked, and what was not

**Screens**, each at 1440x900 and 390x844: Chats (a new chat, a conversation, a Team chat, the dock), All conversations, Agents and an Agent's nine tabs, Kanban, a Task and New task, Inbox, Home, Library, Skills, Numbers, Activity log, search, Help, every Settings section, the Plan board (its home, templates, boards, members, Your cards, Your activity, Your account, a board, a card, all five views, filters, menus, automations, power-ups, share, export, import), and the pages outside the app: sign in, first run, forgotten and changed password, invitation links, page not found.

**The last walk** was on `main` after every fix had merged (3f3255e, 23 December): every page, every Settings section and an Agent's nine tabs, as an Administrator at both sizes and as a Manager, a Contributor and a Viewer on a phone. It found nothing left to fix.

**Roles**: Administrator on every screen; the install owner on Backups, Engine logs, Usage and Providers; Manager, Contributor and Viewer on the main screens and the Settings sections each can open.

**Actions**: create, edit, rename, move, complete, archive, restore, undo and delete, on Tasks, Plan cards and conversations, and on a Plan card's checklists and comments; dragging a card, a list, a Task, a checklist's item and a calendar's card, by mouse and by finger; every popover, menu, window and confirmation of the Plan board, a Task, a conversation and Settings opened one by one; long and Arabic messages, titles and names; several uploads at once, a large file, a wrong type and an Arabic file name, in chats, Team chats, a Task, an Agent's Library, a Plan card, the logo and the photo, and a wrong file in Import; settings saved, reloaded and read again; twenty-one controls pressed with the connection cut; cancelling halfway, pressing twice and going back; searches that find nothing; empty lists, 44 conversations, 47 Tasks in one column and 63 cards in one list.

**Not checked, because the Engine here is a fake one**: real replies and how they stream, tools at work, an Agent's live screen, provider sign-ins and their models, connected apps and their figures in Numbers, voice and dictation with a real microphone, and real speeds. What the app shows around them was looked at; whether they work was not.

**Also not checked**: a real phone with its own keyboard (the phone size was a browser's), browsers other than Chromium, email as it arrives, and an update or a restore of an install.
