# The first week of a new Company: what stops people, and what was done

24 December 2026. Kept current while the work goes on. Everything was driven on the local app in a real browser, at 1440 px and at 390 px, from an empty database. The Engine is a stand-in, so nothing here judges what a real model answers. Nothing has been tried on the live install yet: the steps are at the end.

Eleven pull requests came of it. Nine are merged. Two are open, held back by tests that are red on `main` for other reasons (#4749, #4765, #4766): #4727 and #4742.

## The walk

| Person | What they meet, and the presses to a first useful reply | Where they would have stopped, before | Now |
|---|---|---|---|
| **Installs it** | Setup form (1), alone or a team (2), a chat with Lead, first message (1), "no AI account" with the way to Providers (1), add a key (4), back to the chat (1), Try again (1). About ten presses, and nobody to ask | The page said "All set", and the missing AI account came up only when the first message failed. One lost reply at the question and it could not be answered at all | The chat says so above its box before anything is written. They can connect the account first and save the failed message |
| **First Administrator of a second Company** | The link, the form (1), then the same | A refused password emptied the form | What was typed stays |
| **Manager or Contributor** with an Invite link | The form (1), Lead's Team chat, a message (1). 2 presses | Tapping the link again the next day: "This link no longer works. Ask your Administrator for a new one." | "You already joined with this link", with their Company to open |
| **Viewer** with an Invite link | The form (1). They read, and write nothing | Told to "tell me in your own words", with no box to write in | Told whom to ask |

With an AI account connected before anyone is invited, a person who was sent only a link has a reply from Lead in two presses.

**The first day's work.** With no AI account a private chat and a Team chat both say what is missing and who can add it. A Task with no Agent says "Needs an Agent". An Agent with no Skill, App, Routine, file or memory says so on each of its tabs.

**The week after.** The same figures stood on Numbers, on Usage and on the Agent's page, for one day of use and for nine, and the days added up to the total.

## Faults, the costliest first

### A person is stopped and cannot tell why

| What a person met | State |
|---|---|
| **"Will you work alone or with a team?" could not be answered** once the reply to the answer was lost, or it was answered in another tab: "Answer not saved. Try again." however often it was pressed. For a team, the invite links were made and shown to nobody, then made twice. "Make an invite link" in Settings had the same fault. | Fixed, #4685 |
| **An interrupted setup could not be taken up again** with the same email: "Check the names and email", for ever. | Fixed, #4684 |
| **A second tab, or the setup link opened again,** ended on a blank page or "Page not found". | Fixed, #4684 |
| **An Invite link tapped again by the person who joined with it** told them to ask for a new one. So did the link of a person whose answer was lost as they joined, though their account was made. | #4727, open |
| **On a phone, one long name pushed Copy link off the screen,** on the only screen that shows the links. | Fixed, #4725 |
| **A new Company's only person forgot their password** and was told to ask an Administrator, which is themselves. The server has a command for it, and the page now names it. | #4742, open |

### The app says something untrue

| What a person met | State |
|---|---|
| **"No company yet", "Nothing in the log yet", "No agent yet"** when the database had only failed to answer once. | Fixed, #4683 |
| **"All set" in a Company whose Agents cannot answer.** | Fixed, #4705 |
| **"An Administrator can attach one on the Agents page"** while Lead was still being set up. Nobody can, and Lead arrives by itself. | Fixed, #4705 |
| **0 tokens, 0 runs and 0 Skills with the Engine down.** Numbers rightly gave no figure for the same thing. | Fixed, #4710 |
| **"Busiest hours" was in UTC and did not say so.** Work at 10:00 in Cairo read "08:00–09:00". | Fixed, #4710 |
| **A person who left was told "You were removed",** and the Members change log said that they had removed a member. | Fixed, #4725 |
| **"Write a name of 1 to 80 characters"** for a good Company name saved with no connection. "Check the names and email" when the server was the one in trouble. | Fixed, #4736 and #4684 |
| **"Nothing yet this week"** beside "Runs and chats: 8". 57 yen written as "57.00". | Fixed, #4721 |

### What was typed is gone

| What a person met | State |
|---|---|
| **The setup form emptied** on a short password or a lost connection. | Fixed, #4684 |
| **Two people filling in the Company's details at once:** saving the website wiped the description the other had just written. | Fixed, #4736 |

### An empty page that does not say what it is for

| What a person met | State |
|---|---|
| **People told to do what their Role cannot:** a Viewer to write, a Manager to have Lead make an Agent. An Agent's Files were blank for a Contributor and a Viewer. | Fixed, #4708 |
| **Numbers did not say which apps fill it.** Settings › Apps offers 39, and two do. | Fixed, #4721 |

No one landed in another Company's page or another person's session, and nobody got a Role they should not have.

### Handed to other sessions

- #4691: a part that asks a read just as another part leaves it is told that the read failed.
- #4715: with the Engine stopped, the install owner is told to ask the install owner. Fixed since by another session, #4726.

## Left, with the reason

- **The names typed under "Who's on your team?" go on a reload,** and so do links that were made and not yet copied. The page says that they are shown only now. Settings › Members lists the links, to cancel and make again. Keeping them would mean keeping a link's secret in the browser.
- **A person signed in with an account in another Company** who opens an Invite link must still press "I already have an account" and give their password again.
- **"Per day" on Usage is in UTC.** The Engine groups the days itself. The page now says so.
- **Used links stay on the Administrator's open page** until Done is pressed, though the table above them already shows who joined.

## Questions for Omar

1. **Where should a person in several Companies land after signing in?** Today it is the first by name, not the one they used last. For someone added to a second Company in their first week, that may be the wrong one each morning. Remembering it is something new to keep.
2. **What should happen when the only Administrator is away?** A Manager can make password links, change Roles below their own and read everything, but nobody can invite a person, connect an AI account or an App. The only way on is a second Administrator made beforehand, and nothing suggests one.

## Tried and found sound

- **A second Company** on the same install: its own address, Lead and first question. The first Company's address answers "Page not found" there. An Arabic Company name works.
- **Invite links** opened by a Member, by the Administrator who made them, after their use, and with an email that has an account, in capitals or with a plus.
- **A Company worked alone** that invites its first person: it becomes a team by itself, and the Administrator's open page shows who joined with no reload.
- **The Engine down or still starting:** Lead appears by itself in Chats, Agents, Settings, Home and the board once it answers. A message sent meanwhile stays in the box, and the page says why.
- **The Activity log with 1,211 rows:** every page read with none missing or twice; who, kind and period together; "today" in a zone 14 hours ahead; rows of a person and an Agent who are gone.
- **Figures** in yen, dinars and two currencies at once, a refund, one row, none, and twelve digits.
- **After connecting the AI account,** the chat offers Try again on the message that had failed, and a new chat opens with Lead's own questions.
- **Leaving:** a Member leaves from a phone in two presses, and the last Administrator is told why they cannot.
- **Names** of 120 letters with no space, Latin and Arabic, on a phone.
- **Read in the pinned Engine image:** its usage days follow its container's clock, which an install leaves at UTC.

## What could not be judged here

For Hermes, on the live install after an update, with a test Company and test people. Each says what is right.

1. **From a link to a reply.** Make a Company with `gtmworks company add --name "Test"`. Open its link on a phone, answer "Alone", and connect a test AI account from the line above the box. *Right:* back in the chat, Lead opens with its questions, and answers.
2. **An Engine that starts slowly.** Open that link within seconds of the command. *Right:* the chat says that Lead is being set up, and Lead appears with no reload.
3. **An invited person.** Send a Contributor link, join on another phone, and write to Lead in the Team chat. *Right:* a reply. Tap the link again: "You already joined with this link."
4. **The first Agent.** As its Administrator, press "I want someone to run our Meta and Google ads" and send it. *Right:* Lead makes the Agent or asks one question. The stand-in cannot show whether a real model does.
5. **The first limit.** On an account near its limit, write until it is reached. *Right:* the chat says when it resets. Here only the words for it could be seen.
6. **Usage after a day.** Compare Usage's "Busiest hours" with when the team worked. *Right:* the same hours, on the reader's clock.
7. **The Engine off.** Stop the test Company's Engine and open Usage and Skills. *Right:* "Unavailable", and that the Skills cannot be read. No zero.
