# A whole working day on a phone, in Arabic

24 December 2026.

The day was done on the local app with its demo team, in a real browser as a phone: touch and no mouse, at 390x844 and 360x640, upright and on its side, first in Chromium and then again in WebKit, Safari's engine. Names, messages, cards and file names were Arabic, with English words, numbers and links in the same line. Words were written the way a phone's keyboard writes them: one word growing in the field, not key by key. The keyboard was stood in for by taking part of the window's height away; the connection was cut and brought back; the page was put away, and closed as a phone closes one it needs room from.

**No real phone was used.** What only a real one can show is in the script at the end.

**The short answer:** every task of the day can be finished on a phone now, but for three things a Team chat does not have on any screen (see "Questions"). Three faults stopped people outright: a Plan board search that wrote gibberish on Android, a chat that could not begin with a document, and Arabic that was there and not found.

## The day, task by task

"Touches" are counted from the open app, without the letters typed.

| Task | Can it be finished? | Touches before | After |
|---|---|---|---|
| **1. Morning.** See what is new, open it, answer, come back | Yes | A comment: 2, then two screens of scrolling to find it, then Reply | 2, and the comment is in front of you with Reply under it |
| Back to the same place in the list | Yes | 1 | 1 |
| The same from a link, signed out | Yes, but the card opens at its top (question 4) | sign-in, then scrolling | the same |
| **2. Asking an Agent.** Start a chat with a photo and a PDF | **Was not possible:** a new chat took images only | Send a message first, then 4 | 4 |
| Correct a message | Yes | 4 | 4 |
| Stop a reply | Yes | 1 | 1 |
| Answer a question of several parts | Yes, but Skip was 20 px high | 1 for each part | the same |
| Read a long reply with a table, code and a link | Yes, but numbers and links were drawn wrong, and on an iPhone the Arabic stood on the wrong side | - | - |
| Copy a reply, a table or a code block | Yes | 1 | 1 |
| **3. The team.** Write, and call an Agent by an Arabic name | Yes | 3 | 3 |
| Call a colleague, reply to one message, react | No: a Team chat has none of these, on a computer either | - | - |
| Find what was said last week | In private chats yes. The Team chat is in no search | 2 | 2 |
| **4. The boards.** Make a card, set its date | Yes | 3 and 4 | 3 and 4 |
| Its people, its labels, by search | **Not on Android:** the box wrote every word wrong | - | 4 |
| Call a colleague in a comment | The list of people was behind the keyboard | Close the keyboard, then 2 | 2 |
| Comment, tick, attach a picture | Yes, but the line being written was behind two bars | 3, 1, 3 | 3, 1, 3 |
| Move a card to another list, sort a list | Yes | a hold and a drag; 3 | the same |
| Make a Kanban Task and see it | Yes, but it was made out of sight | 4, then up to 6 swipes to find it | 4 |
| **5. Looking for something** | Partly: see the faults | 2 | 2 |
| **6. An Administrator away.** Invite a person | Yes | 4 with Copy | 4 |
| Change a Role | Yes | 4 | 4 |
| Change an Agent's instructions | Only by pushing a row of tabs sideways, with no sign of it | 5 and a guess | 5 |
| Turn a Routine off, read the numbers | Yes | 1, 0 | 1, 0 |
| Connect an App and come back | Read in the code: the way back is there. Step 9 below | - | - |
| **7. The road.** No connection while sending, commenting, uploading or signing in | Yes. What was typed stays, and the page says so | - | - |
| The phone closes the page while you write | A chat came back. **A card's description or comment was lost** | write it again | 0 |
| The phone locked while others write | Yes. The chat catches up by itself in under 3 seconds | 0 | 0 |
| **8. What leaves the app.** Emails, notifications | Read in the wrong order when an Arabic name came first | - | - |
| Print a card | **A blank sheet** from a phone | - | - |
| An exported file | Yes | - | - |

## Faults, the costliest first

"Fixed" is merged to `main`, but where another word stands.

### Work lost

| What a person met | Now |
|---|---|
| **A card's description or comment half written was gone** when the phone closed the page for room, or it was opened again. | Fixed, #4992 |

### Can't be finished on a phone

| What a person met | Now |
|---|---|
| **On Android, searching a Plan board card's Members or Labels wrote every word wrong.** `ليلى` became `لليليلليلىليلى` and nobody was found. The archive, the board's labels, Power-Ups and the emoji search did the same, in any language. | Fixed, #4885 |
| **A chat with an Agent could not begin with a document,** and two photos from a camera were "too large to send together". | Fixed, #4894 |
| **On Android the keyboard lay over a page's foot:** a dialog's Save, a form's last fields, the line being written on a Plan card. | Fixed, #4895 |
| **The people an @ offers on a card were behind the keyboard,** and the list stayed open once one was picked. | Fixed, #4978 |
| **A card printed from a phone was a blank sheet;** from a computer it was pale grey on white. | Fixed, #4987 |
| **On an iPhone before iOS 26.2 the message box stayed one line high,** however long the message. | Fixed, #4989 |
| **An iPhone zoomed the page in on every field touched,** the message box too, and left it wider than the screen. Known from how Safari works: it can't be seen on an emulated phone, so it is step 1 of the script. | Repaired, #4895 |
| **An Agent's Settings, Log and Learning were past the screen's edge,** with no sign that there was more. | Fixed, #4914 |
| On an iPhone on its side, before iOS 26, a Kanban Task's window covered the board's first columns and left a gap at the other end. | Fixed, #5002 |

### Arabic that says something else, or is not found

| What a person met | Now |
|---|---|
| **A number written against a Latin word was drawn as another number:** `3.2x` as `2x.3`, `1,200kg` as `200kg,1`. A phone number came last group first, and a link with an Arabic path in pieces. | Fixed, #4865 |
| **A notification or an email that starts with an Arabic name read backwards:** `منى moved تقرير to جاهز` showed as `جاهز to تقرير moved منى`. A long Arabic subject broke the mail's own rules. | Fixed, #4903 |
| **Arabic that was there was not found** in any search or filter: `الحملة` for `حملة رمضان`, `٢٠٢٦` for `2026`, `عبد الله` for `عبدالله`, two words in the other order, a colleague without their hamza. | Fixed, #4877 |
| **The same for words said in a chat:** `القهوه` did not find `القهوة`. | Fixed, #4913 |
| **The last letter of a name lost its dots** wherever a name is cut short to one line: `علي` was drawn `على`, and `بيج` lost its foot. | Fixed, #4984 |
| **On an iPhone an Arabic reply, message or list stood on the left,** and a list's dots lay outside it. | Fixed, #4973 |
| **Lists of names were in no order a person reads:** every `أ` before every `ا`, so `أحمد` and `احمد` stood far apart. | Fixed, #4959, and a Plan board list's "Sort by name", which it had missed, #4998 |
| A chat that began with a photo was named by gtmworks's own note to the Agent: `… --- Your copies of the attached files`. | Fixed, #4894 |
| Two Arabic initials on a card's face joined and read as a word (`لح`). | Fixed, #4958 |
| A file's name on a card was cut to a few letters. | Fixed, #4982 |

### Untrue, or nothing said

| What a person met | Now |
|---|---|
| **The Team chat hid its newest message** when the keyboard opened, and opened some 50 px above its end. | Fixed, #4895 |
| **A Task just made was out of sight,** and the form opened from Done said "New task — Done" for a Task that goes to Ready. | Fixed, #4928 |
| On a phone the Kanban search says "No tasks match" while the match is in a column out of sight. It is the Kanban board's own work, so it is filed. | Filed, #4979 |
| The board told a finger to "Press Z to undo" and to "drag files here". | Fixed, #4958 |

### Many more touches than on a computer

| What a person met | Now |
|---|---|
| A notification about a comment opened its card at the top, two screens above the comment. | Fixed, #4957 |
| Skip, in a question of several parts, was 20 px high. | Fixed, #4990 |
| Four small buttons gave a finger 16 to 30 px. | Fixed, #4914 |
| The menu of a Plan board's list: 18 acts of 32 px, "Archive this list" right above "Archive all cards". | Fixed, #5003 |
| Six menus and windows with acts of 20 to 39 px, the notifications' own filters among them. | Fixed, #5004 |

Four mistakes were my own and were caught before a person met them:

- The first repair for the keyboard brought the tab bar back at the press on Save, which moved Save from under the finger. The bars now follow the keyboard and never the press.
- The repair for cut names made a label without a name too small for a finger. A test caught it.
- The order of names (#4959) missed the Plan board's "Sort by name". Trying it by hand showed that.
- A repair for a comment's link opened signed out read the address in the sign-in form, which a security rule of this repository forbids. It was closed (#4999), and is question 4.

One was caught only after it merged, by the whole suite on `main`: #4984 gave names a taller line, and in the phone's menu an Agent's face with a one-line name then stood 3 px lower than one with a two-line name. It is ticket #5005, and another session's repair for it is #5008.

## Pictures

Before on the left, after on the right.

Numbers and links in an Arabic reply: ![](pictures/numbers-and-links.png)

The dots of a name's last letter: ![](pictures/arabic-letters.png)

An Arabic reply in Safari's engine: ![](pictures/arabic-side-safari.png)

A long message on an iPhone before iOS 26.2: ![](pictures/message-box-older-iphone.png)

Skip, in a question of several parts: ![](pictures/question-skip.png)

The notifications: ![](pictures/notifications.png)

A Task's window on an iPhone on its side, before iOS 26: ![](pictures/task-window-sideways.png)

A card printed from a phone, after. Before, the sheet was blank: ![](pictures/printed-card.png)

## Left, with the reason

- **An Arabic title cut short can end in the last letters of an English word** (`يا …d` for `يا Lead`). The browser cuts at the line's visible edge, and an English word in an Arabic line ends there. Only measuring each title by script would change it.
- **An Arabic text inside a line of code** joins the Arabic after it, as in every code editor. A file named `٢.png` is drawn as browsers draw it.
- **`مسئول` does not find `مسؤول`.** The hamza sits on another letter in each. Every other way of writing a hamza is found.
- **On its side with the keyboard open, a chat shows its box and little else.** A phone has some 190 px there.
- **Signing in with no connection says "Could not sign in."** It does not say that the connection is the reason. What was typed stays, and the next press works.
- **A file picked for a card with no connection must be picked again.** The page says that it was not saved, and nothing is added twice. A chat keeps its file.
- **Editing a comment already posted** is not kept when the phone closes the page. The comment itself stays as it was.
- **"Your prompts", the round button over a long chat,** can lie on the first word of one Arabic line. A small scroll clears it, and its place is the design's.
- A test of ours can fail when it runs across midnight in Cairo (`tests/plan-board-views.spec.ts`, seen once on #4984; it passed when run again). Another race in a Plan board test is filed, #4972.

## Questions for the owner

1. **Should a Team chat let a person call a colleague, answer one message, or react?** None exists today on any screen, and this work adds no features. A team that lives in it on their phones will ask for all three.
2. **Should the one search look inside the Team chat?** It finds words in a person's private chats only, so "what did we say last week" has no answer there.
3. **Should a notification come when an Agent has answered?** A phone is told about cards, dates and faults, and never that the reply it waits for is there.
4. **May sign-in keep the comment a link named?** A link to a comment, opened signed out, opens the card at its top after sign-in. The place is in the part of the address after `#`, which no server is told, and `tests/sign-in-rate-limit.test.mjs` forbids the sign-in form to read it. I suggest that the sign-in page hands that part to the server, which checks the whole address as it does now; the rule then holds as written.
5. **Should a link to a card show anything when it is shared in WhatsApp?** Today it shows "gtmworks" and nothing of the card, which is also the private choice.

## Tried and found sound

- **No connection:** a message stays in its box, with its file, and "Could not send the message". A comment on a card says that it may be saved and won't be posted twice, and then is not. A sign-in keeps its fields.
- **A phone locked while a colleague wrote,** with its connection gone too: the Team chat shows everything within three seconds of being opened. A board whose connection went silent notices it and reads itself again.
- **The page closed while writing:** a chat and a Team chat bring the words back.
- **Every page** at 390x844, 360x640, 640x360 and 844x390 in Chromium, and 56 pages in WebKit, the main ones on their side too: nothing is wider than the screen and no page fails.
- **Every menu button** of 15 pages, opened in WebKit and measured: the seven that were too small are above, and the others give a finger 40 px or more. On an open card "Actions" and "Add" were measured on their own.
- **The morning in WebKit:** a colleague's mention is in the Inbox and under the bell with its words, a press opens the card with the comment in the middle of the screen, and Back returns.
- **In WebKit from start to end:** a new chat with a photo and a PDF, a long reply, copy, correct, stop, the question box; a card made, moved, dated, given to a person, ticked, commented on and given a file; a Kanban Task made, found and dragged; an invite, a Role, an Agent's instructions, a Routine turned off.
- **Files with Arabic names,** digits and brackets, in a chat and on a card: sent, shown and named as written.
- **CSV exports** open in Arabic (they carry the mark a spreadsheet needs), and a downloaded file keeps its Arabic name.
- **What an older Safari does not know:** the styles and scripts were read for features newer than Safari 17.5, the oldest one supported. Two had no way round them, and are above (#4989, #5002).
- **The microphone in Safari's format, and marking part of a reply with a finger:** read in the code, not driven. Steps 7 and 14 below.

## To try on a real iPhone and a real Android phone

Use a test Company. Each line says what is right. Some twenty minutes for each phone.

| # | Do this | What is right | Phone |
|---|---|---|---|
| 1 | Open a chat and touch the message box. Then the search box of a Plan board card's Members. | The page does not grow, and nothing has to be pinched back. Two fingers still zoom it. | iPhone |
| 2 | Write a message, and look over the keyboard. | The box and the newest message are just above it. The tab bar is out of the way, and comes back when the keyboard closes. | Android |
| 3 | The same. | The box is just above the keyboard. The top of the page may be pushed up: scroll to bring it back. | iPhone |
| 4 | In a Plan board card, press Members and write `ليلى` with the keyboard's own suggestions on. | The word stands as written, and the list narrows letter by letter. | Android |
| 5 | Open New task on the Kanban board, write a title, and press Add task with the keyboard still open. | The first press adds it. | Both |
| 6 | Press Read aloud on a long Arabic reply, one that takes more than ten seconds to begin. | It plays to its end. If the page says that the browser didn't let it play, Safari has forgotten the press: the player must be started by the press itself (`app/read-aloud.tsx`). | iPhone |
| 7 | Dictate two Arabic sentences, and allow the microphone when asked. | Both are in the box. | Both |
| 8 | Allow notifications, lock the phone, and have a colleague with an Arabic name comment on your card. | The line reads name, "commented on", card, in that order. Pressing it opens the card at that comment. | Both |
| 9 | Add gtmworks to the home screen, open it from there, press Connect on an App, sign in at the vendor and come back. | You are back in gtmworks, and the App says that it is connected. | Both |
| 10 | Start a chat, press "+", Attach a file, and take a photo with the camera. Then a PDF with an Arabic name. | Both are in the message, with their names whole. | Both |
| 11 | Take a call in the middle of writing a long message. | The words are there after it. | Both |
| 12 | Ask an Agent for three points in Arabic. | The words begin at the right edge, and the dots are at their right, inside the message. | iPhone |
| 13 | In a comment on a card write `@` and two letters of a colleague's name, then touch the name. | The list is above the keyboard. One touch puts the name in, and the list closes. | Both |
| 14 | Hold a finger on a word of a long reply, draw the marks over two lines, copy, and paste in WhatsApp. | The two lines arrive as they were read. | Both |
| 15 | Write a message of six lines. | The box grows with it up to a part of the screen, then scrolls. | iPhone before iOS 26.2, if one is at hand |
| 16 | Write half a description on a card, open the camera and three heavy apps, and come back. | The page may load again. The card says that you have unsaved edits, and they are there. | Both |
| 17 | Open a card, and print it (iPhone: Share, Print; Android: the browser's menu, Share, Print). | The preview shows the card in black on white. | Both |
| 18 | Open the bell and touch "Mentions", then "Only unread", without aiming. | The first touch takes each. | Both |
