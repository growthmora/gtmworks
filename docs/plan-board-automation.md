# The Plan board's Automation

A Plan board's **Automation** (a board's ⋯ menu › Automation) does the board's routine work for its people: a rule that
acts when something happens, a button that does several things in one press, a schedule that acts at a time, a rule on
a card's due date, and a report made on a schedule. A board's Admins and Members make and change them; an Observer reads
them. Each is a sentence of a trigger and its actions, saved under the board, and each run is written in the board's
activity and in Automation › Activity.

## Rules

A rule acts when something happens on the board: a card is added to a list, moved into one, marked complete, given a
label or a member, or has a checklist finished.

> **Example.** *When a card is moved into "Published", mark the due date complete and move the card to the top of the
> list.* In Automation › Rules press **Create automation**, choose the trigger *when a card is moved into a list* with the list
> "Published", add the actions *mark the due date complete* and *move the card to the top of the list*, and save.

## Buttons

A button does its actions when a person presses it: a **card button** shows on every card's back and acts on that card,
a **board button** shows in the board's head and acts on the board.

> **Example.** *A card button "Ready for review" that moves the card to "In review", adds the label "Review" and adds
> the board's editor as a member.* In Automation › Card buttons press **Create button**, name it, add the three actions,
> and save. It shows under Automation on each card's back.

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
