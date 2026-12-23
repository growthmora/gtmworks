# Who gets in, who sees what, and what happens when that changes

Members, Roles, Guests, invite and password links, sign-in and sessions, several Companies on one install, the Activity log, Outside assistants, files and search. Tested on 23 December 2026 on the local app with its demo data: several people signed in side by side in a real browser, and every route, table and readable function called directly by people who should get nothing.

Seventeen faults were found and fixed, and every fix is merged. Most were seen in the running app first; numbers 6, 9 and 16 were found in the code and are shown by their tests. No hole that was found is left open.

Nothing here has been tried on the live install yet: the steps are at the end. An install is protected only once it is updated, and numbers 1 to 9 are the reason to update soon.

## Faults, the costliest first

### Someone saw or did what they should not

| # | What was wrong | State |
|---|---|---|
| 1 | **An Outside assistant's sign-in was held to its tools at `/mcp` only.** ADR 0051 says that an assistant does what its tools do and nothing else. The gateway, the database and the pages now hold it to that. | Fixed, #4364 |
| 2 | **A link outlived the person who made it.** An Administrator who was removed could come back with an Invite link they had made earlier, and a Member with a Guest link. A person's open links now end when their standing does, and the log says so. | Fixed, #4366 |
| 3 | **A tab left open for one person wrote as the next.** After another person signed in on the same browser, the first tab sent messages, comments and Settings changes in the second one's name, and the log named the wrong person. | Fixed, #4393 |
| 4 | **In the same tab, a new password became the other person's.** They were locked out of their next sign-in. The same fix covers a Guest's Plan board, which #4393 did not reach. | Fixed, #4409 |
| 5 | **A session ended elsewhere was still accepted by the database.** Pages refused it at once. | Fixed, #4421 |
| 6 | **A private chat stayed live after the right to read it ended.** A removed Member, or one whose Agent was hidden, went on receiving the reply until it finished. An Agent's Screen and the Kanban board did not notice "log out on every device". | Fixed, #4373 |
| 7 | **A Manager could export a Kanban board with the Tasks of Agents hidden from them.** The same fix takes a hidden Agent's name out of the list of what the Provider keys reach. | Fixed, #4374 |
| 8 | **A Manager could add a Member,** which is an Administrator's act. A person removed from the Company could still write in a Screen note they had sent. | Fixed, #4368 |
| 9 | **An App's full address went to every Member.** With some servers the address holds the key. Other Roles now see the server only. | Fixed, #4395 |

### Someone was locked out, or lost work

| # | What was wrong | State |
|---|---|---|
| 10 | **A person who shares a former Member's name could not join.** Every Invite link made in that name said "can't be used any more, ask for a new one", and the new one said the same. A person who had deleted their account and was invited again met it too. | Fixed, #4378 |
| 11 | **A password over 72 bytes (36 Arabic letters) spent the password link,** signed the person out everywhere and saved nothing. | Fixed, #4383 |
| 12 | **A Plan board vanished when the sign-in ended,** with the open card and the comment being written, while the page said that nothing was lost. It now keeps all of it, and goes on by itself after signing in again. | Fixed, #4387 |

### The app said something untrue, or left a person stuck

| # | What was wrong | State |
|---|---|---|
| 13 | **A dropped connection was told as "this link can't be used any more"** on all four link pages. A person already a Member had nothing to press. | Fixed, #4383 |
| 14 | **A removed Member's open page said nothing** while every request failed. A changed Role was not seen until a reload. The Plan board still waits for the next page, on purpose. | Fixed, #4402 |
| 15 | **The Activity log** had no line when an Administrator ended a Member's assistant, and said that a person who left "removed" themselves. A removed Member stayed on Plan boards as a row with no name. | Fixed, #4395 and #4387 |
| 16 | **A password link that could no longer be used still showed its form,** and refused the password after it was chosen. | Fixed, #4410 |
| 17 | **Switching Company from a Routine's result or the Plan board** could open "Page not found". | Fixed, #4407 |

### Two faults of this session's own

The full test suite, which runs after each merge, found both. In its last finished run, with fixes 1 to 17 and #4426 in it, the first of these was the only failure; #4437 has merged since, with that test passing.

- **Fix 14 (#4402) loaded an open Plan board anew when its person's Role changed,** and a comment being written there would have gone. The board now stays as it is, as before, and every other page follows the Role (#4431, fixed by #4437). Whether an open board should follow a Company Role by itself is already question 3 in `lab/boards-bugs-report`.
- **Fix 3 (#4393) made two tests fail** (#4424, #4425). They send one person's request again as another person, which that fix now refuses a step earlier. The product was right, so the tests were corrected in #4426, and what they prove is the same.

## Left, with the reason

- **A live voice call goes on until it is ended,** even if its person is removed meanwhile. The browser talks to the voice service directly, and gtmworks holds nothing it could close.
- **A few things end within a minute, not at once:** an open chat about 50 seconds after the change, a Screen within 60. Both are the intervals already written in the code.
- **A former Member's password is saved after their Invite link is spent.** If the sign-in service fails in between, they are a Member again and need a password link. It was read in the code and not seen: the one cause found, a password too long, is now refused first.
- **During an update,** an Outside assistant hears "try again" for the minutes between the migration and the new server.

## Questions for Omar

1. **Should a person who deleted their account be able to come back with the same email?** Today the join page says the email has an account, and signing in to it is refused. They can only join with another email.
2. **Should a Manager read the titles of other Members' deleted private chats?** The Activity log shows them. ADR 0072 keeps private chats from Managers, but the log line is older than that decision.
3. **Should a Guest see the names of all the Company's Members?** On a board open to the whole Company, the list of people to put on a card names everyone. No emails are shown.
4. **Should Viewers and Contributors see what an Agent costs?** Its page shows 30 days of cost to everyone who sees the Agent (#3996), while the Usage page is for Managers and Administrators.
5. **When an Administrator ends a Member's assistant, should it end in the Member's other Companies too?** It does today, as one connection reaches them all.

## Tried and found sound

- **Every route in `lib/route-permissions.mjs`** that a page or person calls, 1,635 calls, by a Viewer, a Contributor, a Manager, a Guest, a removed Member, another Company's Administrator and nobody signed in, with ids that were not theirs, one Agent hidden. After the fixes nothing came back that they may not see. The setup, link, account and mail routes, the Plan board's and the Engine's dashboard are not in that count: they were tried on their own or read.
- **The database asked directly:** 106 tables and 530 calls of its read functions, by the same outsiders. Nothing of the Company was answered, beyond a Guest's own boards being on and a removed person being told which Company removed them. A Viewer meets a hidden Agent's id in three answers, never its name.
- **Administrators at the same moment:** two removing, lowering or leaving at once, 12 rounds. One Administrator always remained.
- **Links:** opened by two people at once, sent twice, after they were used, cancelled or ended; a first-Administrator link's claim was read. Each is spent once. A double press makes one link, and one removal.
- **Signing out:** Back, a saved address and another Company's address all lead to sign-in and back again. No loop was found, and no address leads off the site.
- **Emails** with capitals, spaces around them or a plus sign, and Arabic names. The same email in two cases is one account.
- **Read in the code, not driven:** Outside assistants' tools, each of which asks the Role, the Agent and the Company again; what the browser keeps for each person and Company; the caches; the calendar link, share links, push and emails of the Plan board after a removal; file addresses and search.

Server actions were read and not called one by one.

## To try on the live install

For Hermes, with test people in a test Company. Update first, so the new gateway file and migrations are in.

1. **An assistant still works.** Ask your own connected Claude to list the Agents, then to send a message. *Right:* both work, with no new sign-in.
2. **A link ends with its maker.** Make a second Administrator, let them make an Invite link, then remove them. *Right:* the link's page says it can't be used any more, and the Activity log has "cancelled" under your name.
3. **Signed out everywhere.** Sign in as a test person on two browsers. On one, open a board card and type a comment without saving. On the other, log out of all devices, then press Comment on the first. *Right:* the words stay, and the page says you are signed out. Sign in again in another tab, press Comment: it is saved once.
4. **Removed while a reply runs.** As a test Contributor, ask an Agent for a long reply. Remove them. *Right:* within a minute the reply stops arriving, and their page says that they are no longer a member.
5. **A Role changes.** Open Settings › Members as a test Manager and make them a Viewer from another browser. *Right:* within about ten seconds the page is read only, without a reload.
6. **Two people, one browser.** Leave a Team chat open as one person, sign in as another in a second tab, then send from the first. *Right:* it is refused, and the words stay in the box.
7. **A link on a bad connection.** On a phone, open an Invite link in flight mode with the page already loaded once. *Right:* "Couldn't check this link", and Try again works once the connection is back.
