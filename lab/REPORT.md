# The parts no fault hunt had driven: what breaks, and what was done

2026-12-24. The work goes on; this page is kept current. Most of it was tried on the local app with demo data, the fake Engine and a real browser. Some flows were not driven: they were read in the code, or are held by tests the repository already had, and "Tried and found sound" says which. What the real Engine does was checked in the pinned image where a line says so. A fault is marked fixed only when a test fails without its fix. "Written" means fixed and proved, and waiting for one of the three pull requests open at once to merge.

## Faults, the costliest first

### Work lost, or put in the wrong place

| What a person met | Now |
|---|---|
| **Dictation lost words**: typed while the spoken ones were being written, spoken while a message was going out, before a second recording, or in a chat left meanwhile. Scrolling a phone's page threw the recording away. | Fixed, #4554 |
| **A live talk or a voice message could go to another message**, or be gone after a failed send, and a microphone unplugged or taken by another tab was not said. | Fixed, #4593 |
| **In the Plan board, dictated words landed in another card's box**, and the microphone stayed on after its box closed. | Fixed, #4579 |
| **A Screen note lost what was written in it** on Back, Send, Close and a slow save; two presses saved it twice. | Fixed, #4556. This fix brought a fault of its own (#4580: a page held back with nothing unsaved), fixed in #4583 |
| **Forgetting one memory note threw away the words typed over another.** | Fixed, #4618 |
| **A Project's idea was saved over newer words** from another window, and lost when a failed save was closed. | Fixed, #4619 |
| **An Agent that had worked for months could not be exported at all**: its chats and attachments were counted though they never travel. Some files Export wrote, Import refused. | Fixed, #4628 |
| **A copied Agent changed its model without a word** when the key came later, and its switched-off Skills came on. | Fixed, #4603 |
| **A saved view of the sidebar stored what the person's other device had chosen**, not what was on this screen. | Fixed, #4636 |
| **Vocabulary whose save failed was gone from its box** (Settings › Voice). | #4671, being merged |
| **A person's own note for the Agents was replaced** when one read of it had failed: Your account drew an empty box over it, and saving one new line said "Note saved." | #4661, being merged |
| **The older note came back over the newer one** after leaving Settings and pressing Back. Reduce motion showed off while it was on, the same way. | Written |
| **Refine and Learn threw away a message half written** in the chat they open. | Fixed, #4653 |
| **Words dictated into a Plan board card's description were lost** when Save was pressed before they were written. | Fixed, #4652 |

### Seen or changed by someone it is not for

| What a person met | Now |
|---|---|
| **An exported Agent's file carried a key** written inside a Skill's script. | Fixed, #4571 |
| **A Screen note kept a secret of the screen it was left on** in its name and markup, though its picture hid it. | Fixed, #4550 |
| **The wake word went on listening for up to an hour after its person signed out** elsewhere. | Fixed, #4640 |

### Said, and not true

| What a person met | Now |
|---|---|
| **An Outside assistant was told "Company not found", "you are a Viewer" or "sign in again"** when gtmworks could not read its own database for a moment. | Fixed, #4558 |
| **Search said there was nothing before it had looked**, or when a source could not be read; Arabic typed another way found nothing, and the wrong letters were marked. | Fixed, #4609 |
| **The Plan board's finders and an Agent's memory did not find an Arabic name typed another way** (أحمد and احمد, حملة and حمله). | Fixed, #4629 |
| **Two people taking control of a Screen at once: one was told "You have control" and had none**, and what they typed went nowhere. | Fixed, #4637 |
| **A file or folder an Agent named with a colon was not listed**, so it could not be seen, downloaded or deleted. | Fixed, #4620 |
| **Downloading a file over 25 MB said it had started**, and nothing came. | Fixed, #4635 |
| **Business lines that could not be read were drawn as "none"**, and open chats kept the old Company knowledge after a save whose log was refused. | Fixed, #4643 |
| **A label deleted on a person's phone stayed on their laptop** and answered "Try again" for ever; a new one never appeared. | Fixed, #4662 |
| **A Skill switched off showed as on again** when the person came back to the Skills page within five minutes, and one just installed from the hub was missing from the list. | Fixed, #4642 |
| **The Plan board was "Page not found"** when the database was slow for a moment. | Fixed, #4659 |

### Stuck

| What a person met | Now |
|---|---|
| **A page opened with no connection was the browser's error page**, with no way on in the installed app. | Fixed, #4602 |
| **A long Project or label name pushed the row's buttons off the screen.** | Fixed, #4612 |
| **A long Screen note could not be sent back as "Still not fixed".** | Fixed, #4654 |
| An Agent's voice sample played after its page was left, with nothing to stop it. | #4671, being merged |
| A Screen note said "Speech-to-text is off for this Company" when only its check had been lost, and its microphone stayed off. | #4670, being merged |
| Settings › Members took a failed read of which Agents each Member sees as none; its lists of Members and Agents did the same (read, not driven). | #4661, being merged |
| Parts of Settings said "Try again" with nothing to press (Add-ons, Outside assistants, the Company's details). | #4661, being merged |

## Left, and why

- **A folder that holds only hidden files says "Empty" and cannot be deleted.** Rare. Deleting it would delete files nobody was shown.
- **Names with a backslash, or over 128 characters, are not listed.** A deliberate guard on file addresses, with its test.
- **A file over 25 MB in a Plan card or the Company Library's window** says only that it can't be read right now. Same limit, a less exact sentence.
- **A folder an Agent's list could not wholly read** says "none" beside "some files can't be read".
- **Right after gtmworks starts with the Engine down**, All conversations searches Agents' names only, since the chats' titles are the Engine's.
- **An Agent's own Skill named `line-…`** is taken for a business line and left out of its exported file. None of the Engine's own Skills is named so.
- **Same-named labels** can be made; each works as its own.
- **The composer's `@` list** compares an Agent's Arabic name letter by letter. That file belongs to the chat session's open pull request (#4604).
- **An Outside assistant's chats** begin "[from Claude]" in lists' previews, as their messages do.
- **Pages left open across an update** are #4495's.

## Questions for Omar

1. **A Skill saved under a name the Agent already has replaces the old one without asking**, and a Skill removed from the hub goes at once. Should gtmworks ask first?
2. **On a phone a person who takes control of the Agent's Screen can tap but not type**: the keyboard never opens. Is typing there wanted?
3. **Voice settings open in two tabs**: the older tab's save puts back its three choices together (#3160 made it so). Is that still wanted?
4. **"You have control" stays while the connection is lost** (#752 made it so, as control is held for a while). Should it say the connection is lost?
5. **Two places are called "Library"**: the Company's and an Agent's. One name each?

## Tried and found sound

Driven in the running app:

- **Outside assistants**, with a real MCP client: the tools with normal and hostile input. The same call twice with one key makes one Card. Another Company's Agent or Card, a wrong id, half a call, a message over the limit and a 30 MB body are refused in plain words. A person made a Viewer or removed between two calls is refused at the next one; two assistants of one person keep apart.
- **Skills**: wrong formats, empty and over-long text refused with the reason and the text kept; switches saved with no connection go back and say so; two switches pressed at once are both kept.
- **Business lines and Company knowledge**: the same name, another case or a blank refused; two people editing one line, the second is told and keeps their words; a save with no connection keeps them too.
- **Files**: zero-byte, a picture that is not one, HTML, SVG, PDF, CSV and Arabic Markdown; over 25 MB and duplicates refused; an upload cut by a lost connection leaves nothing behind.
- **Screen notes on a phone**: made, edited, saved with no connection, sent, answered.
- **Add-ons**: installed and removed from two tabs at once; the Plan board's data is there after it is installed again; words typed in a Card while the Add-on is removed stay.
- **Pages left and come back to**, by a link or by Back: a Card made on the Kanban board; the Company's name and description; Your profile; and an Agent's name, description, instructions, personality, compression, thinking level, archive and loop.
- **On a phone**: the pages of these areas opened at 390 px, with nothing wider than the screen or out of reach.

Read in the code, or held by tests that were already there, and **not driven by hand**:

- **The Agent's Screen**: two people wanting it, a page that loses its connection or dies while in control, and who may watch or take it (`tests/agent-screen.spec.ts`, `tests/screen-stream.test.mjs`).
- **An Agent's file**: only an Administrator exports or imports; a crafted archive is refused; no key, sign-in, chat or memory travels (`tests/agent-copy.test.mjs`).
- **Read aloud**: one reply at a time, and stopping (`tests/components/read-aloud.test.tsx`).
- **Voice**: leaving a page before the microphone is allowed leaves it off.
- **Memory**: a note changed meanwhile is not overwritten; forgetting twice is harmless.
- **Learning**: pausing, resuming and running the curator ask the Engine first and confirm after; its own browser spec passes (`tests/agent-learning.spec.ts`).
- **Labels and Projects**: another person's labels are not read or changed; deleting a Project keeps its chats.
- **Add-ons and Screen notes**: the server lets only an Administrator install, remove, delete data or approve.
- **Kept pages**: an Agent's Files and the Numbers dialogs read their own data each time they are drawn.
- **The pinned Engine** locks its settings file while a Skill is switched.

## For Hermes to try on the live install

The fake Engine says what it is told, so these need the real one:

1. **Voice**: with Arabic chosen in Settings › Voice, dictate two sentences, and go on typing before the words arrive. Both must be there.
2. **Live voice**: talk to an Agent, and unplug the headset while it answers. The page must say the microphone is gone, and keep what was said.
3. **Wake word**: turn it on, sign out in another tab, and see the microphone light go off within a minute.
4. **Read aloud**: play a long Arabic reply, then press another; only the second must be heard.
5. **The Agent's Screen**: two people press Take control together. One has it, and the other reads who. Then the one with control closes the tab, and the other takes it.
6. **Company knowledge**: change one fact with a chat open, and ask about it in that chat and in a new one. Both must answer with the new fact.
7. **A Skill switched off**: ask the Agent for work only that Skill describes, and see that it does not follow it.
8. **Export an old Agent, import it in another Company**: its instructions, Skills and look are there; its keys, Apps and chats are not.
