# The first week of a new Company: what stops people, and what was done

First version, 24 December 2026. The work goes on and this page is kept current. Everything was driven on the local app in a real browser, at 1440 px and at 390 px, from an empty database. The Engine is a stand-in, so nothing here judges what a real model answers.

"Written" means fixed and proved by a test that fails without the fix, and waiting to be merged: no more than three pull requests are open at once.

## The walk

| Person | Presses to the first useful reply | Where they would have stopped, before | Now |
|---|---|---|---|
| **Installs it** (AI account by key) | Setup form 1, alone 2, first message 1, to Providers 1, add the key 3, back and Try again 2 | After setup, the page said "All set" and nothing about the missing AI account until the first message failed | The chat says so above the box, with the way to Providers |
| **First Administrator of a second Company** | Setup form 1, then as above | A refused password emptied the form | What was typed stays |
| **Manager, Contributor** with an Invite link | Join 1, message 1 | Tapping the link again after joining: "This link no longer works. Ask your Administrator for a new one." | Being fixed |
| **Viewer** with an Invite link | Join 1. They read, and write nothing | Told "Tell me in your own words and I'll make it", with no box to tell it in | Told whom to ask |

## Faults, the costliest first

### A person is stopped and cannot tell why

| What a person met | State |
|---|---|
| **"Will you work alone or with a team?" could not be answered** once the reply to the answer was lost: "Answer not saved. Try again." for ever, though it was saved. For a team, the invite links were made and shown to nobody, and made twice on the next press. The same in Settings › Members. | #4685 |
| **An interrupted setup could not be taken up again** with the same email: "Check the names and email", for ever. | #4684 |
| **A second tab, or the setup link opened again**, ended on a blank page or "Page not found". | #4684 |
| **An Invite link tapped again by the person who joined with it** tells them to ask for a new one. | Being fixed |

### The app says something untrue

| What a person met | State |
|---|---|
| **"No company yet", "Nothing in the log yet", "No agent yet"** when the database had only failed to answer. | #4683 |
| **"All set" in a Company whose Agents cannot answer.** | Written |
| **"No agent is attached. An Administrator can attach one on the Agents page"** while Lead is being set up. Nobody can attach one, and Lead arrives by itself. | Written |
| **Usage said 0 tokens and 0 runs, and Skills said 0**, with the Engine down. Numbers rightly gave no figure for the same thing. | Written |

### What was typed is gone

| What a person met | State |
|---|---|
| **The setup form emptied** on a short password or a lost connection. | #4684 |

### An empty page that does not say what it is for

| What a person met | State |
|---|---|
| **Members told to do what their Role cannot**: a Viewer to write, a Manager and a Contributor to ask Lead for an Agent. The Files of an Agent were blank for a Contributor and a Viewer. | Written |

### Handed to another session

- A part that asks a read just as another part leaves it is told that the read failed: #4691.

## Tried and found sound

- **A second Company** on the same install: its own address, Lead and first question. The first Company's address answers "Page not found" there. An Arabic Company name works.
- **Invite links** opened by a Member, by the Administrator who made them, with an email that has an account, in capitals or with a plus.
- **The Engine down or still starting**: Lead appears by itself in Chats, Agents, Settings, Home and the board once it answers, with no reload.
- **The Activity log with 1,211 rows**: every page read with none missing or twice; who, kind and period together; "today" in a zone 14 hours ahead; rows of a person and an Agent who are gone.
- **After connecting the AI account**, going back to the chat offers Try again on the message that had failed.

## Questions for Omar

None yet.

## What could not be judged here

To be written as steps for the live install at the end.
