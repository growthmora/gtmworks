# A whole day on a phone, in Arabic

24 December 2026. The work goes on, and this page is kept current.

The day was done on the local app with its demo team, in a real browser as a phone: touch and no mouse, at 390x844 and 360x640, upright and on its side, in Chromium, and the main pages again in WebKit. Names, messages, cards and file names were Arabic, with English words, numbers and links in the same line. Words were written the way a phone's keyboard writes them: one word growing in the field, not key by key. The keyboard itself was stood in for by taking part of the window's height away.

**The short answer:** every task of the day can be finished on a phone now, but for three things a Team chat does not have on any screen (see "Questions"). Three faults stopped people outright: a Plan board search that wrote gibberish on Android, a chat that could not begin with a document, and Arabic that was there and not found.

## The day, task by task

"Touches" are counted from the open app, without the letters typed. They are the same before and after where one number stands.

| Task | Can it be finished? | Touches before | After |
|---|---|---|---|
| **1. Morning.** See what is new, open it, answer, come back | Yes | A comment: 2, then two screens of scrolling to find it, then Reply | 2, and the comment is in front of you with Reply under it (in work) |
| Back to the same place in the list | Yes | 1 | 1 |
| **2. Asking an Agent.** Start a chat with a photo and a PDF | **Was not possible:** a new chat took images only | Send a message first, then 4 | 4 |
| Correct a message | Yes | 4 | 4 |
| Read a long reply with a table, code and a link | Yes, but numbers and links were drawn wrong | - | - |
| Copy a reply, a table or a code block | Yes | 1 | 1 |
| **3. The team.** Write, and call an Agent by an Arabic name | Yes | 3 | 3 |
| Call a colleague, reply to one message, react | No: a Team chat has none of these, on a computer either | - | - |
| Find what was said last week | In private chats yes. The Team chat is in no search | 2 | 2 |
| **4. The boards.** Make a card, set its date | Yes | 3 and 4 | 3 and 4 |
| Its people, its labels, by search | **Not on Android:** the box wrote every word wrong | - | 4 |
| Comment, tick, attach a picture | Yes, but the line being written was behind two bars | 3, 1, 3 | 3, 1, 3 |
| Make a Kanban Task and see it | Yes, but it was made out of sight | 4, then up to 6 swipes to find it | 4 |
| **5. Looking for something** | Partly: see the faults | 2 | 2 |
| **6. An Administrator away.** Invite a person | Yes | 4 with Copy | 4 |
| Change a Role | Yes | 4 | 4 |
| Change an Agent's instructions | Only by pushing a row of tabs sideways, with no sign of it | 5 and a guess | 5 |
| Turn a Routine off, read the numbers | Yes | 1, 0 | 1, 0 |
| **7. The road.** No connection while sending or commenting | Yes. What was typed stays, and the page says so | - | - |
| The phone locked while others write | Yes. The chat catches up by itself in under 3 seconds | 0 | 0 |
| **8. What leaves the app.** Emails, notifications | Read in the wrong order when an Arabic name came first | - | - |

## Faults, the costliest first

### Can't be finished on a phone

| What a person met | Now |
|---|---|
| **On Android, searching a Plan board card's Members or Labels wrote every word wrong.** `ليلى` became `لليليلليلىليلى` and nobody was found. The archive, the board's labels, Power-Ups and the emoji search did the same, in any language. | Fixed, #4885 |
| **A chat with an Agent could not begin with a document,** and two photos from a camera were "too large to send together". | Fixed, #4894 |
| **On Android the keyboard lay over a page's foot:** a dialog's Save, a form's last fields, the line being written on a Plan card. | Fixed, #4895 |
| **An iPhone zoomed the page in on every field touched,** the message box too, and left it wider than the screen. Known from how Safari works: it can't be seen on an emulated phone, so it is step 1 of the script below. | Repaired, #4895 |
| **An Agent's Settings, Log and Learning were past the screen's edge,** with no sign that there was more. | Fixed, #4914 |

### Arabic that says something else, or is not found

| What a person met | Now |
|---|---|
| **A number written against a Latin word was drawn as another number:** `3.2x` as `2x.3`, `1,200kg` as `200kg,1`. A phone number came last group first, and a link with an Arabic path in pieces. | Fixed, #4865 |
| **A notification or an email that starts with an Arabic name read backwards:** `منى moved تقرير to جاهز` showed as `جاهز to تقرير moved منى`. A long Arabic subject broke the mail's own rules. | On its way, #4903 |
| **Arabic that was there was not found** in any search or filter: `الحملة` for `حملة رمضان`, `٢٠٢٦` for `2026`, `عبد الله` for `عبدالله`, two words in the other order, a colleague without their hamza. | Fixed, #4877 |
| **The same for words said in a chat:** `القهوه` did not find `القهوة`. | Fixed, #4913 |
| A chat that began with a photo was named by gtmworks's own note to the Agent: `… --- Your copies of the attached files`. | Fixed, #4894 |
| Two Arabic initials on a card's face joined and read as a word (`لح`). | In work |

### Untrue, or nothing said

| What a person met | Now |
|---|---|
| **The Team chat hid its newest message** when the keyboard opened, and opened some 50 px above its end. | Fixed, #4895 |
| **A Task just made was out of sight,** and the form opened from Done said "New task — Done" for a Task that goes to Ready. | On its way, #4928 |
| The board told a finger to "Press Z to undo" and to "drag files here". | In work |

### Many more touches than on a computer

| What a person met | Now |
|---|---|
| A notification about a comment opened its card at the top, two screens above the comment. | In work |
| Four small buttons gave a finger 16 to 30 px. | Fixed, #4914 |

One fault was my own, caught before it was sent: the first repair for the keyboard brought the tab bar back at the press on Save, which moved Save from under the finger. The bars now follow the keyboard and never the press.

## Pictures

Before on the left, after on the right.

Numbers and links in an Arabic reply: ![](pictures/numbers-and-links.png)

## Left, with the reason

- **An Arabic title cut short on a phone can end in the last letters of an English word** (`يا …d` for `يا Lead`). The browser cuts at the line's visible edge, and an English word in an Arabic line ends there. Only measuring each title by script would change it.
- **An Arabic text inside a line of code** joins the Arabic after it, as in every code editor.
- **`مسئول` does not find `مسؤول`.** The hamza sits on another letter in each. Every other way of writing a hamza is found.
- **Turned on its side with the keyboard open, a chat shows its box and little else.** A phone has some 190 px there.

## Questions for the owner

1. **Should a Team chat let a person call a colleague, answer one message, or react?** None exists today on any screen, and this work adds no features. A team that lives in it on their phones will ask for all three.
2. **Should the one search look inside the Team chat?** It finds words in a person's private chats only, so "what did we say last week" has no answer there.
3. **Should a notification come when an Agent has answered?** A phone is told about cards, dates and faults, and never that the reply it waits for is there.

## Tried and found sound

- **No connection:** a message stays in its box with "Could not send the message". A comment on a card says that it may be saved and won't be posted twice, and then is not.
- **A phone locked while a colleague wrote,** with its connection gone too: the Team chat shows everything within three seconds of being opened, with nothing pressed.
- **Every page** at 390x844, 360x640, 640x360 and 844x390 in Chromium, and 21 pages in WebKit: nothing is wider than the screen and no page fails.
- **Files with Arabic names,** digits and brackets, in a chat and on a card: sent, shown and named as written.
- **Inbox:** a Task opened from it and Back returns to the same list.
- **An invite link** for an Arabic name, a Role, an Agent renamed in Arabic, its instructions edited with the keyboard open.
- **CSV exports** open in Arabic (they carry the mark a spreadsheet needs), and a downloaded file keeps its Arabic name.
- **The microphone in Safari's format:** read in the code, not driven.

## To try on a real iPhone and a real Android phone

Use a test Company. Each line says what is right.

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
