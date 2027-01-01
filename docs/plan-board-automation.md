# The Plan board's Automation

A Plan board's **Automation** (a board's ⋯ menu › Automation) does the board's routine work for its people: a rule that
acts when something happens, a button that does several things in one press, a schedule that acts at a time, a rule on
a card's due date, and a report made on a schedule. A board's Admins and Members make and change them; an Observer reads
them. Each is a sentence of a trigger and its actions, saved under the board, and each run is written in the board's
activity and in Automation › Activity.

## Rules

A rule acts when something happens on the board: a card is added to a list, moved into one, marked complete, given a
label or a member, or has a checklist finished; or when the board's content reviewer answers it: its content is
accepted, changes are requested, or it is rejected. Each answer is a trigger of its own, in one list or any. So is its
content being submitted for review by a person or an Agent.

> **Example.** *When a card is moved into "Published", mark the due date complete and move the card to the top of the
> list.* In Automation › Rules press **Create automation**, choose the trigger *when a card is moved into a list* with the list
> "Published", add the actions *mark the due date complete* and *move the card to the top of the list*, and save.

> **Example.** *When a card has its content accepted in "Review", move it to the top of "To publish".* The reviewer
> accepts the piece, and within seconds its card is in the next list with no move by hand.

A rule acts on an answer once, and only while what was answered still stands: when a newer version was submitted, or the
card's description or a submitted attachment changed, before the rule ran, it changes nothing and its line in Activity
says why. No rule or button gives, changes or replaces an answer, and moving a card publishes nothing. With no such rule,
an answer leaves the card where it is, and Rules names the answers that no rule moves a card for and offers one.

### Send to review

**Send to review** submits a card's content to the board's reviewer as its Content section holds it, from a rule or a
button. *Checked by* is a field of the action; left empty, it is whoever moved the card or pressed. The same content is
one submission however often the card comes in. When something is missing nothing is submitted, and the card and the
rule's log say what. A board without a reviewer asks for one before the rule is saved.

A card that another rule or a button moves into the list is not sent, as no rule sets off another: the card says so, and
a person submits it from the card or moves it in. To send a card in the same run, put both actions in one rule.

Each list whose rules act on a card that enters it says so under its name, in one line that opens those rules.

### Ready-made sets

Automation › Ready-made sets makes a few rules together on lists you choose, whatever they are called; a board has none
until one is added.

| Set | A card that | then |
| --- | --- | --- |
| Content | enters the review list | is sent to review; accepted or sent back for changes, it moves to the list chosen for each |
| Team tasks | enters the done list | is marked complete |
| Client | enters the client's list | is sent to review; accepted, it moves to the list chosen |

A set says which answers it moves no card for and takes a list for each.

## Buttons

A button does its actions when a person presses it: a **card button** shows on a card's back and acts on that card,
a **board button** shows in the board's head and acts on the board.

> **Example.** *A card button "Ready for review" that moves the card to "In review", adds the label "Review" and adds
> the board's editor as a member.* In Automation › Card buttons press **Create button**, name it, add the three actions,
> and save. It shows under Automation on each card's back.

A card button shows on every card until lists are chosen for it under **Show only in these lists**; then it shows only on
the cards in those lists, and comes and goes as a card moves. A press from a page that has not seen the card move is
refused and changes nothing. When every list chosen for a button was archived, deleted or moved to another board, the
button shows on no card, and Card buttons says so under its name, until a list is chosen again or one of them is restored.

> **Example.** *A card button "Send to review" that shows only in "Ideas" and "Drafts".* In its editor tick the two
> lists: a card in "Published" never offers it.

## Scheduled

A scheduled rule acts at a time: every day, on chosen days of the week, on a day of the month, or on a day of the year,
in the time zone of the person who saved it.

> **Example.** *Every Monday at 09:00, sort the list "This week" by due date.* In Automation › Scheduled press
> **Create automation**, choose *every week* on Monday at 09:00, add *sort the list by due date* with the list "This
> week", and save.

## Due date

A due date rule acts on the cards whose due date comes: a number of days or hours before it, on the day, or after it,
on cards not yet complete.

> **Example.** *A day before a card is due, add the label "Due soon" and mention its members in a comment.* In
> Automation › Due date press **Create automation**, choose *1 day before the due date*, add the two actions, and save.

## Reports

A report is a card made at the top of a list, by a scheduled rule or a board button: the board's snapshot (its open
cards in each list), its cards due in the next 7 days, the cards its maker was added to, or its overdue cards. A report
can also be sent by email, daily, weekly or monthly, to the person who asks for it or to every member of the board,
once the install sends email.

> **Example.** *Every Monday at 09:00, a card "Overdue cards" at the top of "Triage", and the same report by email to
> every member of the board.* In Automation › Reports press **Overdue cards** under Create report, choose the list
> "Triage", and save; then under **Email** choose *Weekly* and under **To** choose *All board members*.

## Where to see what ran

Automation › **Activity** lists each run: when, what it acted on, and why a run did nothing (a list it names was
archived, a member it names left the board). A rule whose action can no longer run is turned off, and its maker is
told in the bell.
