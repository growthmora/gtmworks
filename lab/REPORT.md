# Faults in the Plan board and the Kanban board

What a marketing team would have lost, or been told wrongly, on the two boards, and what became of each fault. 23 December 2026.

Twenty causes were found and reproduced, and each has a fix with a test. Six smaller things are left, with the reason. Six questions are Omar's.

Every fix is merged. In the last run of the whole test suite on `main` with all of them in, every test of the two boards passed; its only failures were two tests of archiving chats (#4322, #4323). Nothing here has been tried on the live install yet: the steps for that are at the end.

## Faults, by what they cost a team

### A change was lost or undone

| Fault | What a team saw | State |
| --- | --- | --- |
| Changes still being saved ended with the page | Three cards moved on a slow line, or behind a file being uploaded, then Kanban or Chats opened: none of the three was saved, and nothing said so | Fixed, #4245 |
| Undo took back other people's work | Z after a rule had acted undid the rule's act on a colleague's card. Z on a due date also wrote over a later date someone else had set | Fixed, #4181 |
| A copied board lost most of each card | Copying October to start November dropped descriptions, checklists, files, covers and stickers. A board showing a mirrored card could not be copied at all (503). Copying a list or a card, or making a board from a template, each dropped other parts, and all of them dropped Agents | Fixed, #4238 |
| A due date set just after someone else's was dropped in silence | The later person's date was not kept, which is right, but the card showed the other date with no word | Fixed, #4295 |
| A setting changed under someone writing took their words | When an Admin changed who may edit, or closed the board, every open page loaded anew and a comment or description being written was gone | Fixed, #4262 |
| A file too large among several was left out without a word | Five files attached together, one over 10 MB: the next file's "Uploading…" replaced the refusal at once, so all five seemed attached | Fixed, #4299 |
| Two to-dos of a Kanban Task ticked quickly | The second tick was refused and went away | Fixed, #4227 |
| A card sent back from the archive shared its place with another | People saw the list in two orders, and a card dropped between the two landed beside both | Fixed, #4269 |

### A date was wrong, or a reminder came wrongly or never

| Fault | What a team saw | State |
| --- | --- | --- |
| A monthly card of the 31st drifted to the 28th for good | After February it was due 28 March, 28 April and so on. A yearly card of 29 February did the same, and a daily card at midnight in Cairo moved to 01:00 after the clocks changed | Fixed, #4219 |
| A start date landed a day early across a clock change | When a repeating card was completed, or a card was moved on the Calendar view | Fixed, #4177 |
| A reminder set nearer never came | Moved from "a day before" to "an hour before" after the first had come, the second never did | Fixed, #4236 |
| A reminder by email came after the due date | People are emailed about once an hour until they choose otherwise, and "5 minutes before" waited for that hour | Fixed, #4236 |
| A closed board went on reminding people | Every dated card of a finished campaign still sent notifications, pushes and emails | Fixed, #4257 |
| An email said "is due soon" of a card already done | Or archived, or moved to next week, in the hour before the email went | Fixed, #4257 |
| A calendar rule ran late on reopening a board | Monday's cards were made the moment the board was reopened on Wednesday | Fixed, #4261 |
| One bad address repeated a report email | Everyone else was sent the same report every 30 seconds until that address worked | Fixed, #4224 |

### The board said something untrue

| Fault | What a team saw | State |
| --- | --- | --- |
| An open board did not follow the clock | "Due soon", "overdue" and today's cell stayed as they were when the board was opened, on the board, the Calendar, the Dashboard, Your cards and the Company views | Fixed, #4196 |
| With no connection, an unsaved change was not said | "Not saved" was replaced at once by "Reload the page to try again", which was not needed | Fixed, #4274 |
| A Kanban Task's window kept an old Agent | After a colleague gave the Task to another Agent, the window showed the first until it was closed. A Task just moved could also jump back to its old column for up to half a minute | Fixed, #4276 |
| Past 1,000 Tasks, new ones went missing | A Task with no Agent was not on the board of a Manager or a Contributor | Fixed, #4282 |
| How long ago a Kanban Task was made never counted on | A board left open said "10 sec. ago" of a Task made that morning | Fixed, #4293 |

### A person was stuck

| Fault | What a team saw | State |
| --- | --- | --- |
| A role changed on an open board | The page stayed "Disconnected", offered what the old role allowed, and drew nobody's changes until a reload | Fixed, #4262 |
| A removed Agent's Ready Tasks waited for ever | The Engine passes over them, and the tile did not say "Needs assignee" | Fixed, #4289 |

### Someone saw what they should not

| Fault | What a team saw | State |
| --- | --- | --- |
| Taken off a board with a card open | The board went, but the open card stayed with everything in it. The server already refused every later request | Fixed, #4262 |

### One fault of this session's own

The first fix for leaving a board (#4245) made the page listen for its own end at all times. No one lost anything by it, but it hung the Plan board's role check in the full test suite for ten minutes a case (#4284). #4303 makes it listen only while something is unsaved, and the check passes again unchanged.

## Left, with the reason

- **Everything waits behind a file being uploaded.** The board saves one change after another, so while a 10 MB file goes up, colleagues do not see your other changes. Leaving the board no longer loses them (#4245). Sending files beside the queue changes how the board orders its saves, which is more than a repair.
- **A card's number changes when it goes to another board and comes back,** by undo too. Each board numbers its own cards.
- **A new card changed before it is saved, then the page left at once:** the card is kept, the change to it is not. The page has no id for the card yet.
- **A mirrored card's front keeps its board's old name** after that board is renamed, until the page is loaded again.
- **A file over 10 MB in a message emailed to a board is left out,** and the sender is not told. Telling them means sending an email the board does not send today.
- **A report's emails sent once may be sent once more** if the Add-on restarts while one address is failing. What was sent is kept in memory, to avoid a new table.

Outside these two boards, one fault was met and filed: pictures of old screen notes were never deleted (#4275, since fixed by #4291).

## Questions for Omar

1. **Should a Company have its own time zone?** Today each person sees dates in their browser's zone, and a rule or a report uses the zone of the person who set it. A post due 00:30 in Cairo is on the day before for a colleague in London. Nothing is stored wrongly. A Company zone would be a new setting.
2. **Should the CSV export write dates in the person's zone?** It writes them in UTC, so a post at 00:30 on the 31st in Cairo reads as the 30th in a spreadsheet.
3. **When a person's Company Role changes, should their open board load anew by itself?** A role on one board now does. For the Company Role a test holds the page to staying "Disconnected" until it is reloaded, so it was left.
4. **When Undo cannot take back your last act, should it take back the one before?** It does today, by an earlier decision. Someone pressing Z may not notice which act went.
5. **Should a calendar rule missed while the install was down still run once when it is back?** It does today, however late. After #4261 a closed board's rules no longer do.
6. **Should emails about due dates name the date?** They say "is due soon" with no time, because the server does not know the reader's zone.

## Tried and found sound

**Two people at once.** One page was kept open while about 1,000 random changes of some 40 kinds were made through the API, and it was compared after each with a page just loaded: on the board, an open card, the Calendar, Timeline, Table and Dashboard. Two differences came of it: the archive's shared place (fixed) and the mirror's board name (left). Then one person dragged, ticked, labelled, archived and undid on a slow line while another changed the same cards, with the connection dropping at random: 110 rounds, and both pages always ended as the store was. The Kanban board and an open Task's window were tried the same way, about 130 changes, with no difference.

**Undo and redo.** Over 1,000 random acts were each undone, and half made again. Each undo gave back exactly what was there before, but for the card's number.

**Connection.** After a minute offline an open board caught up on everything within about nine seconds. Comments and descriptions being written were kept, and a comment was sent once.

**Dragging.** One card dragged quickly several times, two people dragging the same card, a card dropped into a list being archived, a drag with a filter on, and a list of 300 cards.

**Dates.** Rules on the 31st, on 29 February, on the last and fifth weekday of a month, and across the clock changes of Cairo and New York. The calendar link leaves out templates and mirrors, and is off when its person leaves.

**Rules.** What a rule does sets off no other rule, so none can go round. One whose list, label or member is gone fails with its reason in the log. One that fails halfway leaves nothing behind. Each due date is acted on once, across a restart too.

**Attachments.** Several at once, an Arabic name, a file over 10 MB (refused, in words), an empty file, and one deleted while a colleague had it open.

**Access, asked of the server.** The Plan board's routes that name a board or something on it were called for a private board by a Member who is not on it, and by an Observer; nothing they should not do or see was answered. Every Kanban route was called by a Viewer, and each change was refused. A share link after it is turned off, and a closed board, refuse too.

**Not tried.** The Kanban board ran against the test suite's stand-in for the Engine, not a real one, so a worker restarting in the middle of a run was read in the code and not seen. Emails were read where they are handed to the mail service; none was sent.

## To try on the live install

For Hermes, on a test board with test people only.

1. **After the update.** Open any Plan board. The Add-on's migration `0043_repeat_from.sql` adds one empty column to its cards. *Right:* the board opens and its dates are as before.
2. **A reminder by email.** As a person with email set to "about once an hour", join a card due in 20 minutes with its reminder at 15 minutes before. *Right:* one email within about a minute of the reminder's time, before the due date.
3. **A nearer reminder.** On a card due in 70 minutes, set the reminder to 1 day before and wait for the notification, which comes at once. Then set it to 1 hour before. *Right:* a second notification about ten minutes later, and no third.
4. **A closed board.** Give a card a due date 10 minutes ahead with a reminder at 5 minutes before, and close the board at once. *Right:* no notification and no email.
5. **A month's end.** Set a card to repeat monthly from the 31st and mark it done until it passes February. *Right:* 28 February, then 31 March.
6. **A report with an address that fails.** Send a board's report to two people, one of them at an address the mail service cannot reach just then. *Right:* the other person has one email, not one every 30 seconds.
7. **Cairo's clock change** (the night of 29 to 30 April 2027). The week before, set a card to repeat daily at 09:00 and a rule to run daily at 08:00. *Right:* both keep their hour on 30 April and after.
8. **Leaving the board.** On a phone's connection, attach a file of about 8 MB, move two cards, and open Chats at once. *Right:* back on the board a minute later, the file and both moves are there.
